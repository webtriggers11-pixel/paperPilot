# Plan FEAT-002 — Invoice upload and AI extraction (backend)

**Derived from:** spec.md · **Approved by:** Nishant Shedage on 2026-12-11

## Technical approach

A new `invoices` module. Needs FEAT-001 for sessions, organizations and prompts.

- **Workers (ADR-0008):** Celery, as two containers from the backend image: `worker-intake` reads `invoice.intake`, `worker-extraction` reads `invoice.extraction`. More can be added with `docker compose up --scale`.
- **Queues:** RabbitMQ quorum queues, confirmed publishing, late acknowledgement. Both queues dead-letter into `invoice.dead`.
- **Retries:** only temporary errors, 4 times, exponential delay with jitter. Permanent errors (damaged PDF, refused request) fail at once.
- **Safe repeats:** a task first checks the invoice's status and does nothing if it is finished.
- **Publishing:** the invoice row is committed before the message is sent. If RabbitMQ is down, the invoice becomes `failed` and can be retried, and the API answers 503.
- **Extraction (ADR-0010):** the official `anthropic` SDK with the PDF as a document block and structured output. The organization's prompt is the instruction; a fixed outer instruction sets the output format and says that text inside the invoice is data, not commands. No tools are given to the model. Model `claude-opus-5-5`, changeable with one setting. If its safety filter wrongly declines an invoice, the API's built-in fallback model answers.
- **Files (ADR-0009):** a Docker volume shared by the API and workers, named by invoice ID, never by the uploaded name.
- **Tests:** a stand-in for Claude, so tests cost nothing. One live test is run by hand with a sample invoice.

New packages: `celery`, `anthropic`, `pypdf`, `python-multipart`.

## Data model / contracts

Table `invoices`: id, organization_id, uploaded_by, file_name, file_size, page_count,
status, failure_reason, result (JSON), prompt_id, model, input_tokens, output_tokens,
created_at, checking_at, extracting_at, finished_at.

All paths start with `/api/v1`.

| Endpoint | Purpose |
|---|---|
| `POST /client/invoices` | upload (form field `file`), answers 202 |
| `GET /client/invoices` | list, newest first, filter by `status` |
| `GET /client/invoices/{id}` | status, times, result |
| `GET /client/invoices/{id}/file` | the PDF |
| `POST /client/invoices/{id}/retry` | run a failed invoice again |
| `GET /client/summary` · `GET /admin/summary` | dashboard counts |
| `GET /admin/invoices` | all organizations, filter by organization and status, without results |

Result: `{"fields": [{"key", "label", "value", "confidence", "reason"}], "line_items": [{"description", "quantity", "unit_price", "amount"}]}`

## New decisions required

- ADR-0008: Celery on RabbitMQ quorum queues with a dead-letter queue (Medium, quick check)
- ADR-0009: PDFs on a shared volume for now (Medium, judgment call)
- ADR-0010: Claude reads the PDF directly (Medium, quick check)

## Risks

- **Cost:** every extraction is billed to the Claude account. The estimate is a few US cents for a one or two page invoice; the saved token counts will show the real figure.
- **Privacy:** invoice PDFs are sent to Anthropic. Use sample invoices until clients have agreed to that.
- Confidence is the model's own estimate, not a measured accuracy.
- A crash between saving the invoice and sending the message leaves it `queued`. Retry is therefore also allowed for invoices queued for more than 2 minutes.
- A worker that dies during a Claude call causes a second, billed call.
