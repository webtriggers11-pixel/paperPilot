/**
 * The Harbour & Pine item table as pdf.js reads the digital PDF (FEAT-011, AC3): one run per text item,
 * so a whole description is one run. Fractions of an A4 page, origin top-left; the number columns are
 * right-aligned. A few runs outside the drawn box (the seller above, the subtotal below) must be left out.
 */
import type { Box } from '../../api/types'
import type { Run } from '../findValue'

/** The box a reviewer draws over the table, heading row included. */
export const tableBox: Box = { x: 0.06, y: 0.39, w: 0.86, h: 0.13 }

export const tableDigital: Run[] = [
  { str: 'Harbour & Pine Logistics Ltd', x: 0.08, y: 0.08, w: 0.2265, h: 0.0166 },
  { str: 'Invoice HP-2611', x: 0.78, y: 0.08, w: 0.12, h: 0.0166 },
  { str: 'Description', x: 0.08, y: 0.4, w: 0.0858, h: 0.0119 },
  { str: 'Quantity', x: 0.4876, y: 0.4, w: 0.0624, h: 0.0119 },
  { str: 'Unit price', x: 0.6103, y: 0.4, w: 0.0747, h: 0.0119 },
  { str: 'Amount', x: 0.8532, y: 0.4, w: 0.0468, h: 0.0119 },
  { str: 'Refrigerated transport, Bristol to London', x: 0.08, y: 0.43, w: 0.3066, h: 0.0119 },
  { str: '12', x: 0.5344, y: 0.43, w: 0.0156, h: 0.0119 },
  { str: '780.00', x: 0.6382, y: 0.43, w: 0.0468, h: 0.0119 },
  { str: '9,360.00', x: 0.8376, y: 0.43, w: 0.0624, h: 0.0119 },
  { str: 'Pallet storage, November', x: 0.08, y: 0.455, w: 0.1806, h: 0.0119 },
  { str: '45', x: 0.5344, y: 0.455, w: 0.0156, h: 0.0119 },
  { str: '95.00', x: 0.646, y: 0.455, w: 0.039, h: 0.0119 },
  { str: '4,275.00', x: 0.8376, y: 0.455, w: 0.0624, h: 0.0119 },
  { str: 'Customs handling', x: 0.08, y: 0.48, w: 0.1215, h: 0.0119 },
  { str: '3', x: 0.5422, y: 0.48, w: 0.0078, h: 0.0119 },
  { str: '310.00', x: 0.6382, y: 0.48, w: 0.0468, h: 0.0119 },
  { str: '930.00', x: 0.8532, y: 0.48, w: 0.0468, h: 0.0119 },
  { str: 'Fuel surcharge', x: 0.08, y: 0.505, w: 0.1059, h: 0.0119 },
  { str: '1', x: 0.5422, y: 0.505, w: 0.0078, h: 0.0119 },
  { str: '1,560.00', x: 0.6226, y: 0.505, w: 0.0624, h: 0.0119 },
  { str: '1,560.00', x: 0.8376, y: 0.505, w: 0.0624, h: 0.0119 },
  { str: 'Subtotal', x: 0.6538, y: 0.56, w: 0.0624, h: 0.0119 },
  { str: '16,125.00', x: 0.8298, y: 0.56, w: 0.0702, h: 0.0119 },
]
