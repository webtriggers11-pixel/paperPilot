/**
 * The Harbour & Pine item table as the OCR text layer of the scanned PDF gives it (FEAT-011, AC3): one run
 * per word, each line's words a little up or down (up to 0.002 of the page) and of slightly different
 * heights. The same layout as `table-digital`, so the same drawn box fits it.
 */
import type { Run } from '../findValue'

export { tableBox } from './table-digital'

export const tableScanned: Run[] = [
  { str: 'Harbour', x: 0.08, y: 0.0812, w: 0.0546, h: 0.0161 },
  { str: 'Pine', x: 0.1505, y: 0.0795, w: 0.0312, h: 0.017 },
  { str: 'Description', x: 0.08, y: 0.4012, w: 0.0858, h: 0.0118 },
  { str: 'Quantity', x: 0.4876, y: 0.3985, w: 0.0624, h: 0.0124 },
  { str: 'Unit', x: 0.6103, y: 0.4007, w: 0.0312, h: 0.0112 },
  { str: 'price', x: 0.646, y: 0.398, w: 0.039, h: 0.0129 },
  { str: 'Amount', x: 0.8532, y: 0.4018, w: 0.0468, h: 0.0121 },
  { str: 'Refrigerated', x: 0.08, y: 0.4296, w: 0.0936, h: 0.0115 },
  { str: 'transport,', x: 0.1781, y: 0.431, w: 0.078, h: 0.0126 },
  { str: 'Bristol', x: 0.2606, y: 0.4289, w: 0.0546, h: 0.0118 },
  { str: 'to', x: 0.3197, y: 0.432, w: 0.0156, h: 0.0124 },
  { str: 'London', x: 0.3398, y: 0.4292, w: 0.0468, h: 0.0112 },
  { str: '12', x: 0.5344, y: 0.4303, w: 0.0156, h: 0.0129 },
  { str: '780.00', x: 0.6382, y: 0.4283, w: 0.0468, h: 0.0121 },
  { str: '9,360.00', x: 0.8376, y: 0.4312, w: 0.0624, h: 0.0115 },
  { str: 'Pallet', x: 0.08, y: 0.4535, w: 0.0468, h: 0.0126 },
  { str: 'storage,', x: 0.1313, y: 0.4557, w: 0.0624, h: 0.0118 },
  { str: 'November', x: 0.1982, y: 0.453, w: 0.0624, h: 0.0124 },
  { str: '45', x: 0.5344, y: 0.4568, w: 0.0156, h: 0.0112 },
  { str: '95.00', x: 0.646, y: 0.4546, w: 0.039, h: 0.0129 },
  { str: '4,275.00', x: 0.8376, y: 0.456, w: 0.0624, h: 0.0121 },
  { str: 'Customs', x: 0.08, y: 0.4789, w: 0.0546, h: 0.0115 },
  { str: 'handling', x: 0.1391, y: 0.482, w: 0.0624, h: 0.0126 },
  { str: '3', x: 0.5422, y: 0.4792, w: 0.0078, h: 0.0118 },
  { str: '310.00', x: 0.6382, y: 0.4803, w: 0.0468, h: 0.0124 },
  { str: '930.00', x: 0.8532, y: 0.4783, w: 0.0468, h: 0.0112 },
  { str: 'Fuel', x: 0.08, y: 0.5062, w: 0.0312, h: 0.0129 },
  { str: 'surcharge', x: 0.1157, y: 0.5035, w: 0.0702, h: 0.0121 },
  { str: '1', x: 0.5422, y: 0.5057, w: 0.0078, h: 0.0115 },
  { str: '1,560.00', x: 0.6226, y: 0.503, w: 0.0624, h: 0.0126 },
  { str: '1,560.00', x: 0.8376, y: 0.5068, w: 0.0624, h: 0.0118 },
  { str: 'Subtotal', x: 0.6538, y: 0.5614, w: 0.0624, h: 0.0122 },
  { str: '16,125.00', x: 0.8298, y: 0.5589, w: 0.0702, h: 0.0117 },
]
