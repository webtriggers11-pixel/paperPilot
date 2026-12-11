/** Draws a believable one-page invoice as a PDF, with the standard fonts and no library. */
export function samplePdf(invoice: {
  number: string
  supplier: string
  lines: [description: string, quantity: string, price: string, amount: string][]
}): Buffer {
  const out: string[] = []
  const safe = (text: string) => text.replace(/[^ -~]/g, '-').replace(/[\\()]/g, '\\$&')
  const text = (x: number, y: number, size: number, value: string, font = 'R', color = '0.06 0.09 0.16') =>
    out.push(`BT /${font} ${size} Tf ${color} rg ${x} ${y} Td (${safe(value)}) Tj ET`)
  const box = (x: number, y: number, w: number, h: number, color: string) =>
    out.push(`${color} rg ${x} ${y} ${w} ${h} re f`)
  const quiet = '0.39 0.45 0.55'

  box(0, 806, 595, 36, '0.15 0.23 0.42')
  text(50, 752, 20, invoice.supplier, 'B')
  text(50, 734, 9.5, '14 Wharf Road, Bristol BS1 6XN, United Kingdom', 'R', quiet)
  text(50, 720, 9.5, 'VAT number GB 284 1937 62', 'R', quiet)
  text(430, 748, 26, 'INVOICE', 'B', '0.15 0.23 0.42')

  const facts = [
    ['Invoice no.', invoice.number],
    ['Invoice date', '28 November 2026'],
    ['Due date', '28 December 2026'],
    ['PO number', 'PO-7712'],
  ]
  facts.forEach(([label, value], row) => {
    text(350, 690 - row * 17, 9.5, label, 'R', quiet)
    text(450, 690 - row * 17, 10, value, 'B')
  })
  text(50, 690, 9.5, 'Bill to', 'R', quiet)
  text(50, 674, 11, 'Meridian Foods Ltd', 'B')
  text(50, 659, 9.5, '220 Kingsway, London WC2B 6NH')

  box(50, 588, 495, 24, '0.93 0.95 0.98')
  text(60, 596, 9, 'Description', 'B')
  text(330, 596, 9, 'Quantity', 'B')
  text(400, 596, 9, 'Unit price', 'B')
  text(485, 596, 9, 'Amount', 'B')
  invoice.lines.forEach(([description, quantity, price, amount], row) => {
    const y = 564 - row * 28
    text(60, y, 10, description.slice(0, 48))
    text(330, y, 10, quantity)
    text(400, y, 10, price)
    text(485, y, 10, amount)
    box(50, y - 11, 495, 0.6, '0.86 0.89 0.93')
  })
  const totals = [
    ['Net total', '16,125.00', 'R'],
    ['VAT 20%', '3,225.00', 'R'],
    ['Total due (GBP)', '19,350.00', 'B'],
  ]
  totals.forEach(([label, value, font], row) => {
    text(370, 300 - row * 22, 11, label, font)
    text(475, 300 - row * 22, 11, value, font)
  })
  text(50, 170, 10, 'Payment details', 'B')
  text(50, 154, 9.5, 'IBAN GB29 NWBK 6016 1331 9268 19, please quote the invoice number', 'R', quiet)
  text(50, 60, 8.5, `${invoice.supplier}. Registered in England, company number 08412277.`, 'R', quiet)

  const content = out.join('\n')
  const font = (name: string) => `<< /Type /Font /Subtype /Type1 /BaseFont /${name} /Encoding /WinAnsiEncoding >>`
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /R 5 0 R /B 6 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    font('Helvetica'),
    font('Helvetica-Bold'),
  ]
  let file = '%PDF-1.4\n'
  const offsets = objects.map((body, index) => {
    const offset = file.length
    file += `${index + 1} 0 obj\n${body}\nendobj\n`
    return offset
  })
  const start = file.length
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  file += offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')
  file += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`
  return Buffer.from(file, 'latin1')
}
