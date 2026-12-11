import { CanvasTexture, SRGBColorSpace } from 'three'

const WIDTH = 1024
const HEIGHT = Math.round(WIDTH * Math.SQRT2)
const INK = '#0f172a'
const SLATE = '#526077'
const LINE = '#dbe2ee'

export type Sample = { supplier: string; number: string; total: string; accent: string; lines: [string, string][] }

export const SAMPLES: Sample[] = [
  {
    supplier: 'Harbour & Pine',
    number: 'INV-10482',
    total: '19,350.00',
    accent: '#0d9488',
    lines: [
      ['Refrigerated transport', '9,360.00'],
      ['Pallet storage', '4,275.00'],
      ['Customs handling', '930.00'],
      ['Fuel surcharge', '1,560.00'],
    ],
  },
  {
    supplier: 'Kestrel Packaging',
    number: 'KP-7781',
    total: '2,412.60',
    accent: '#2563eb',
    lines: [
      ['Corrugated boxes', '1,480.00'],
      ['Paper tape', '212.50'],
      ['Delivery', '318.00'],
    ],
  },
  {
    supplier: 'Fjord Tre',
    number: 'F-5520',
    total: '8,904.00',
    accent: '#7c3aed',
    lines: [
      ['Oak boards', '5,120.00'],
      ['Planing', '1,310.00'],
      ['Freight', '690.00'],
    ],
  },
]

/** Draws a made-up invoice, so the sheets in the scene look like paper from a real office. */
export function invoiceTexture({ supplier, number, total, accent, lines }: Sample) {
  const canvas = document.createElement('canvas')
  canvas.width = WIDTH
  canvas.height = HEIGHT
  const draw = canvas.getContext('2d')!
  const text = (value: string, x: number, y: number, size: number, weight = 500, color = INK, align: CanvasTextAlign = 'left') => {
    draw.font = `${weight} ${size}px "Schibsted Grotesk Variable", Arial, sans-serif`
    draw.fillStyle = color
    draw.textAlign = align
    draw.fillText(value, x, y)
  }
  const bar = (x: number, y: number, width: number, height = 14, color = LINE) => {
    draw.fillStyle = color
    draw.beginPath()
    draw.roundRect(x, y, width, height, height / 2)
    draw.fill()
  }
  const left = 92
  const right = WIDTH - left

  draw.fillStyle = '#fff'
  draw.fillRect(0, 0, WIDTH, HEIGHT)
  draw.fillStyle = accent
  draw.fillRect(0, 0, WIDTH, 26)

  text(supplier, left, 148, 58, 800)
  bar(left, 182, 300)
  bar(left, 210, 220)
  text('Invoice', right, 148, 46, 700, accent, 'right')

  text('Bill to', left, 338, 26, 500, SLATE)
  bar(left, 362, 260, 20, '#b3bfd4')
  bar(left, 398, 190)
  text('Number', 620, 338, 26, 500, SLATE)
  text(number, right, 338, 30, 700, INK, 'right')
  text('Date', 620, 392, 26, 500, SLATE)
  text('28 Nov 2026', right, 392, 30, 700, INK, 'right')

  draw.fillStyle = '#eef2f9'
  draw.fillRect(left, 486, right - left, 62)
  text('Description', left + 20, 527, 26, 700)
  text('Amount', right - 20, 527, 26, 700, INK, 'right')
  lines.forEach(([label, amount], index) => {
    const y = 618 + index * 88
    text(label, left + 20, y, 32)
    text(amount, right - 20, y, 32, 600, INK, 'right')
    draw.fillStyle = LINE
    draw.fillRect(left, y + 30, right - left, 2)
  })

  text('Total', 480, 1088, 34, 700, SLATE)
  text(total, right - 20, 1092, 52, 800, INK, 'right')
  bar(left, 1230, 460)
  bar(left, 1262, 380)
  bar(left, 1294, 420)

  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 8
  return texture
}
