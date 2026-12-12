# ADR-0026: Our code finds each value's page, using the PDF's text and local OCR (OCRmyPDF + Tesseract) for scanned pages, kept as a text-layer copy of the PDF

**Status:** Accepted (2026-12-12, with the FEAT-010 plan)
**Date:** 2026-12-12 · **Deciders:** human (cost rule "do in code whatever code can do"; Q3 highlights on scans; Q7 no page column from the model; Q10 yes to OCRmyPDF and Tesseract in the worker image; Q11 English only) + agent (how and where) · **Work item:** FEAT-010
**Relates to:**
- ADR-0020, unchanged: the model's answer and prompt stay as they are, and Gemini still gets the
  original PDF.
- ADR-0009: a second file per invoice on the same volume.
- ADR-0024: the nightly backup copies it with the rest.
- ADR-0019: the original file is never overwritten.

## Confidence

**Level:** Medium
**Basis:**
- OCRmyPDF is a mature, widely packaged wrapper. It adds an invisible text layer to scanned pages
  and leaves pages that have text alone (`--skip-text`).
- Tesseract 5 is the standard open-source OCR engine. Both are CPU-only, and Debian packages them.
- The 2026-12-12 stack research found OCRmyPDF 17.15.1 under MPL-2.0 and Tesseract 5 under
  Apache-2.0.
- Why not High:
  - Nothing has been measured yet on the human's own scans, because none have been supplied. The
    tests use generated scans.
  - The OCR time per page on our host is unknown.
  - The image growth (150–300 MB) is an estimate.

## Research depth

**Depth:** Quick check

**Sources** (from the stack research run for the FEAT-010 spec, 2026-12-12; the planner did not
re-read them):
- https://pypi.org/project/ocrmypdf/: OCRmyPDF 17.15.1, MPL-2.0, Python ≥ 3.11.
- https://ocrmypdf.readthedocs.io/en/latest/: `--skip-text`, `--pages`, `--deskew`,
  `--rotate-pages`, `--output-type pdf`, `--optimize 0`. Tesseract, Ghostscript and qpdf are
  system dependencies.
- https://github.com/tesseract-ocr/tesseract: Tesseract 5, Apache-2.0, `tesseract-ocr-eng`
  language data.

## Context and problem

The review screen (FEAT-010) has to link each value to its page and draw a box around it. The
model's answer has no positions, and adding a page or box column would cost output tokens on every
read. The human ruled that out: "do in code whatever code can do". Text PDFs already carry every
word and its position. Scanned pages carry none, yet the human wants highlights and box-selection
on scans too (Q3). The words and boxes of a scan must be stored somewhere the API, the worker and
the browser can all use.

## Options considered

**How to locate values:**
1. **Our code matches each value against each page's text: pypdf for text pages, local OCR for
   scanned pages, run once in the intake worker.** This is chosen.
   - For: no extra tokens; deterministic; testable.
   - Against: a new system dependency and image weight; OCR errors on poor scans.
2. **Ask Gemini for a page or `box_2d`.** Rejected by the cost rule (more output on every read).
3. **OCR in the browser (tesseract.js).**
   - Against: a new frontend dependency of several MB, slow on every view, and done again by each
     viewer. The page finder on the server would still need OCR.

**Where to keep a scan's words and boxes:**
1. **A text-layer copy of the PDF, `<id>.ocr.pdf`, beside the original on the invoice volume.** This
   is chosen.
   - For: the words and boxes live in the PDF itself. pdf.js (browser highlights and drag-select)
     and pypdf (the page finder) read it exactly as they read a text PDF, with one code path for
     both. Nothing new goes in PostgreSQL. It goes through the existing `FileStorage` class, and
     the nightly backup already copies the folder.
   - Against: a second file per scanned invoice, and the viewer shows a deskewed or rotated copy.
2. **A JSONB column `invoices.ocr_words`.**
   - Against: about 30 kB a page, up to about 1 MB an invoice, on a row read by every list and
     detail query. The browser would need a separate word API and a second matching path.
3. **A table `invoice_pages(invoice_id, page, words JSONB)`.**
   - For: cleaner than option 2.
   - Against: it still needs a words API and a second matching path in the browser, plus a
     migration and the database growth.
4. **An hOCR or JSON sidecar file.** It has the same storage profile as option 1, but needs its own
   reader on both sides.

## Decision

- **Which pages are scanned.** A page is scanned when pypdf extracts fewer than 20 non-space
  characters from it.
- **When OCR runs.** It runs in `Processor.check` (the intake worker, synchronous, with no database
  transaction open), and only when at least one page is scanned and no text copy exists yet. The
  command is:

  ```
  ocrmypdf --skip-text --deskew --rotate-pages --pages <scanned> -l eng --output-type pdf --optimize 0 --jobs 1
  ```

  It runs as a subprocess with a timeout of `PAPERPILOT_OCR_TIMEOUT_SECONDS` (default 240, at most
  280, under the task's 300 s soft limit). The language comes from `PAPERPILOT_OCR_LANGUAGES`
  (default `eng`).
- **When OCR fails.** Any failure (exit code, timeout, missing binary, a signed or encrypted PDF) is
  logged without content and skipped. The invoice is still read, and those values get
  `page: null`. There is no fallback to Gemini.
- **Storing the copy.** It is saved atomically as `<id>.ocr.pdf` by `FileStorage`. The original is
  never changed, and Gemini still gets the original.
- **Finding pages.** After the read, `locate` matches each value, normalised (case folded, no
  whitespace, no `,`, no currency symbols, no trailing `.00` on the value), against each page's
  text from the copy or the original:
  - exactly one page gives that page;
  - none, or more than one, gives `null`.

  The browser uses the same normalisation on pdf.js text to place boxes.
- **What the viewer gets.** `GET .../file` serves the copy when it exists.
- **The image.** Only `worker-intake` gets the system packages, through a Dockerfile stage `ocr`:
  `tesseract-ocr tesseract-ocr-eng ghostscript qpdf`. The Python package `ocrmypdf` is in the
  shared lock file.

## Consequences

- Good:
  - No extra tokens.
  - Highlights and drag-select work on scans as on text PDFs.
  - One matching path on each side.
  - It can be tested with generated digital and scanned PDFs.
- Bad:
  - The intake image grows (estimated 150–300 MB).
  - A scanned invoice is checked more slowly: seconds per page.
  - Up to about 4 minutes before giving up on a very long scan.
- Bad: the viewer and "Open in a new tab" show the OCR'd copy, which can differ slightly (deskewed or
  rotated) from what was uploaded.
- Bad:
  - Values repeated on several pages get no page.
  - Short values may be placed on the wrong occurrence in the browser.
  - pypdf and pdf.js can split text differently, so the server's page and the browser's box can
    disagree.
- FEAT-009 (S3 storage) must move `<id>.ocr.pdf` as well as the original.

## Revisit trigger

- On the human's sample invoices, fewer than 90% of the values on scanned pages are located.
- OCR takes more than 10 s a page at p95, measured from the worker's `ocr ... seconds=` log lines.
- The `ocr` image grows by more than 400 MB.
- A language other than English is needed: add the language pack and the setting.
- Gemini's pricing changes so that positions from the model cost nothing extra.
