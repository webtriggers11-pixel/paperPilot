"""PDFs made in the test, with known words in known places (FEAT-010, ADR-0026).

A page is a list of `Text`, or `(x, y, text)` tuples. `x` and `y` are fractions of the page from
its top left corner, as a stored `Box` is; `y` is the text's baseline.

- `digital_pdf`: a text PDF, Helvetica drawn by a content stream, as most invoices are.
- `scanned_pdf`: the same words as pictures only, with no text layer, as a scanner makes.
- `text_layer_copy`: the words as invisible text (render mode 3), as OCRmyPDF adds to a scan.
"""

from dataclasses import dataclass
from io import BytesIO

from PIL import Image, ImageDraw, ImageFont
from pypdf import PdfWriter
from pypdf.generic import ContentStream, DictionaryObject, NameObject

# A4 in points.
WIDTH, HEIGHT = 595, 842
# Scans are pictures of this many dots per inch.
DPI = 200


@dataclass(frozen=True)
class Text:
    x: float
    y: float
    text: str
    size: float = 12


type PageSpec = list[Text | tuple[float, float, str]]


def _texts(page: PageSpec) -> list[Text]:
    return [item if isinstance(item, Text) else Text(*item) for item in page]


def _escape(text: str) -> bytes:
    raw = text.encode("cp1252")  # WinAnsiEncoding, which the standard fonts use
    return raw.replace(b"\\", b"\\\\").replace(b"(", b"\\(").replace(b")", b"\\)")


def _text_pdf(pages: list[PageSpec], *, invisible: bool) -> bytes:
    writer = PdfWriter()
    font = DictionaryObject(
        {
            NameObject("/Type"): NameObject("/Font"),
            NameObject("/Subtype"): NameObject("/Type1"),
            NameObject("/BaseFont"): NameObject("/Helvetica"),
            NameObject("/Encoding"): NameObject("/WinAnsiEncoding"),
        }
    )
    for page_spec in pages:
        page = writer.add_blank_page(WIDTH, HEIGHT)
        page[NameObject("/Resources")] = DictionaryObject(
            {NameObject("/Font"): DictionaryObject({NameObject("/F1"): font})}
        )
        lines = []
        for item in _texts(page_spec):
            x, y = item.x * WIDTH, (1 - item.y) * HEIGHT  # PDF measures from the bottom
            mode = b"3 Tr " if invisible else b""
            lines.append(
                b"BT /F1 %.2f Tf %s%.2f %.2f Td (%s) Tj ET"
                % (item.size, mode, x, y, _escape(item.text))
            )
        content = ContentStream(None, writer)
        content.set_data(b"\n".join(lines))
        page.replace_contents(content)
    out = BytesIO()
    writer.write(out)
    return out.getvalue()


def digital_pdf(pages: list[PageSpec]) -> bytes:
    return _text_pdf(pages, invisible=False)


def text_layer_copy(pages: list[PageSpec]) -> bytes:
    return _text_pdf(pages, invisible=True)


def scanned_pdf(pages: list[PageSpec]) -> bytes:
    """Each page a picture of its words, black on white, with no text in the PDF."""
    scale = DPI / 72
    size = (round(WIDTH * scale), round(HEIGHT * scale))
    images = []
    for page_spec in pages:
        image = Image.new("L", size, 255)
        draw = ImageDraw.Draw(image)
        for item in _texts(page_spec):
            font = ImageFont.load_default(size=item.size * scale)
            draw.text(
                (item.x * size[0], item.y * size[1]), item.text, fill=0, font=font, anchor="ls"
            )
        images.append(image)
    out = BytesIO()
    images[0].save(out, "PDF", save_all=True, append_images=images[1:], resolution=DPI)
    return out.getvalue()
