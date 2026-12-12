import { describe, expect, test } from 'vitest'
import { findBox, findInRow, keyFromLabel, normalise, normaliseValue, type Run, splitWords, valueVariants, wordsInBox } from './findValue'

// The same vectors as the server's test_pages.py (plan, Data).
describe('normalisation', () => {
  test.each([
    ['₹ 1,234.00', '1234'],
    ['INV / 0912', 'inv/0912'],
    ['Steel Bolts\nM8', 'steelboltsm8'],
    ['$ 99', '99'],
  ])('the value %j compares as %j', (input, normalised) => {
    expect(normaliseValue(input)).toBe(normalised)
  })

  test.each([
    ['₹ 1,234.00', '1234.00'],
    ['INV / 0912', 'inv/0912'],
    ['Steel Bolts\nM8', 'steelboltsm8'],
    ['$ 99', '99'],
  ])('the page text %j compares as %j', (input, normalised) => {
    expect(normalise(input)).toBe(normalised)
  })

  test('folds case and drops every currency symbol, but only a trailing .00 of a value', () => {
    expect(normalise('€ 5 £ 6 ¥ 7 Ab')).toBe('567ab')
    expect(normaliseValue('1.005')).toBe('1.005')
    expect(normaliseValue('100.00')).toBe('100')
  })
})

/** Two lines of a page, as pdf.js gives them: the number split over two runs, the total in one. */
const runs: Run[] = [
  { str: 'Invoice no: INV/', x: 0.1, y: 0.1, w: 0.32, h: 0.02 },
  { str: '0912', x: 0.42, y: 0.1, w: 0.08, h: 0.02 },
  { str: 'Total ₹ 1,234.00', x: 0.1, y: 0.5, w: 0.32, h: 0.03 },
]

describe('findBox', () => {
  test('places a match inside one run on its characters only', () => {
    // "Total ₹ 1,234.00": 16 characters over 0.32, so 0.02 each; "1,234.00" is characters 8 to 15:
    // the value is compared without its ".00", but the box covers the whole printed amount (T10).
    const box = findBox(runs, '1234')!
    expect(box.x).toBeCloseTo(0.1 + 8 * 0.02)
    expect(box.w).toBeCloseTo(8 * 0.02)
    expect(box.y).toBeCloseTo(0.5)
    expect(box.h).toBeCloseTo(0.03)
  })

  test('finds a match across two runs and covers both', () => {
    // "INV/" is the last 4 of 16 characters of the first run.
    const box = findBox(runs, 'inv / 0912')!
    expect(box.x).toBeCloseTo(0.1 + 12 * 0.02)
    expect(box.x + box.w).toBeCloseTo(0.5)
    expect(box.y).toBeCloseTo(0.1)
    expect(box.h).toBeCloseTo(0.02)
  })

  test('a trailing .00 of the value is ignored, a printed one still matches', () => {
    expect(findBox(runs, '₹1,234.00')).toEqual(findBox(runs, '1234'))
    expect(findBox(runs, '1234.00')).not.toBeNull()
    expect(findBox([{ str: '1,234', x: 0, y: 0, w: 0.1, h: 0.1 }], '1,234.00')).not.toBeNull()
  })

  test('takes the first match on the page', () => {
    const twice: Run[] = [
      { str: '45', x: 0.1, y: 0.2, w: 0.04, h: 0.02 },
      { str: '45', x: 0.6, y: 0.7, w: 0.04, h: 0.02 },
    ]
    expect(findBox(twice, '45')).toMatchObject({ x: 0.1, y: 0.2 })
  })

  test('gives no box when the value is not printed, empty or null', () => {
    expect(findBox(runs, 'INV/0913')).toBeNull()
    expect(findBox(runs, ' ')).toBeNull()
    expect(findBox(runs, null)).toBeNull()
    expect(findBox([], '1234')).toBeNull()
  })
})

describe('wordsInBox', () => {
  const words = splitWords([
    { str: 'Steel bolts', x: 0.1, y: 0.3, w: 0.22, h: 0.02 },
    // Printed a little lower but on the same line, and to the left of nothing else.
    { str: 'M8', x: 0.4, y: 0.305, w: 0.04, h: 0.02 },
    { str: 'zinc plated', x: 0.1, y: 0.33, w: 0.22, h: 0.02 },
    { str: 'Far away', x: 0.8, y: 0.9, w: 0.16, h: 0.02 },
  ])

  test('splits runs into words placed by their characters', () => {
    expect(words.map(({ text }) => text)).toEqual(['Steel', 'bolts', 'M8', 'zinc', 'plated', 'Far', 'away'])
    expect(words[1].x).toBeCloseTo(0.1 + 6 * 0.02)
    expect(words[1].w).toBeCloseTo(5 * 0.02)
  })

  test('joins the words whose centre is inside, top to bottom then left to right', () => {
    // In shuffled order, to show the order comes from the positions.
    const shuffled = [words[4], words[2], words[0], words[6], words[3], words[1]]
    expect(wordsInBox(shuffled, { x: 0.05, y: 0.28, w: 0.45, h: 0.08 })).toBe('Steel bolts M8 zinc plated')
  })

  test('leaves out words whose centre is outside, even when they overlap the box', () => {
    // The box ends at 0.25: "Steel" (0.1 to 0.2, centre 0.15) is in, "bolts" (0.22 to 0.32) overlaps but is out.
    expect(wordsInBox(words, { x: 0, y: 0.29, w: 0.25, h: 0.03 })).toBe('Steel')
    expect(wordsInBox(words, { x: 0.5, y: 0.5, w: 0.1, h: 0.1 })).toBe('')
  })
})

describe('keyFromLabel', () => {
  test('makes a key the API accepts from any label', () => {
    expect(keyFromLabel('Vehicle No.')).toBe('vehicle_no')
    expect(keyFromLabel('  E-Way Bill #  ')).toBe('e_way_bill')
    expect(keyFromLabel('2nd reference')).toBe('field_2nd_reference')
    expect(keyFromLabel('₹ ₹')).toBe('value')
    for (const label of ['Vehicle No.', '2nd reference', '₹', 'x'.repeat(200), 'Ünïcode Labél']) {
      expect(keyFromLabel(label, ['x'.repeat(64)])).toMatch(/^[a-z][a-z0-9_]{0,63}$/)
    }
  })

  test('is unique among the keys taken', () => {
    expect(keyFromLabel('Vehicle no', ['vehicle_no'])).toBe('vehicle_no_2')
    expect(keyFromLabel('Vehicle no', new Set(['vehicle_no', 'vehicle_no_2']))).toBe('vehicle_no_3')
    const long = keyFromLabel('a'.repeat(80), ['a'.repeat(64)])
    expect(long).toBe(`${'a'.repeat(62)}_2`)
  })
})

// AC22 vectors, the same in test_pages.py: a value, and forms it must also match.
const DATE_VECTORS: [string, string[]][] = [
  ['2026-11-28', ['28november2026', '28nov2026', '28/11/2026', '28-nov-2026', '28thnovember2026', 'november282026', '28/11/26', '2026-11-28']],
  ['1/2/2026', ['1/2/2026', '01/02/2026', '1february2026', '2026-02-01']],
  ['2026-09-03', ['3sept2026', '3rdseptember2026', '03.09.2026']],
]
const CURRENCY_VECTORS: [string, string][] = [
  ['GBP 19,350.00', '19350'],
  ['Rs. 19,350', '19350'],
  ['19,350.00 INR', '19350'],
  ['₹ 1,25,000', '125000'],
]

test.each(DATE_VECTORS)('AC22: the date %s also matches its usual printed forms', (value, forms) => {
  const variants = valueVariants(value)
  expect(variants[0]).toBe(normaliseValue(value))
  for (const form of forms) expect(variants).toContain(form)
})

test.each(CURRENCY_VECTORS)('AC22: the amount %s also matches without its currency', (value, bare) => {
  expect(valueVariants(value)).toContain(bare)
})

test.each(['INV-10482', '2026-13-45', '12345', 'Kaveri Traders'])('AC22: %s matches only itself', (value) => {
  expect(valueVariants(value)).toEqual([normaliseValue(value)])
})

test('AC22: a date and a priced amount are boxed where they are printed', () => {
  const runs: Run[] = [
    { str: 'Invoice date', x: 0.1, y: 0.1, w: 0.2, h: 0.02 },
    { str: '28 Nov 2026', x: 0.5, y: 0.1, w: 0.22, h: 0.02 },
    { str: 'Total due (GBP)', x: 0.1, y: 0.8, w: 0.3, h: 0.02 },
    { str: '19,350.00', x: 0.6, y: 0.8, w: 0.18, h: 0.02 },
  ]
  const date = findBox(runs, '2026-11-28')!
  expect(date.x).toBeCloseTo(0.5, 5)
  expect(date.w).toBeCloseTo(0.22, 5)
  expect(date.y).toBeCloseTo(0.1, 5)
  const total = findBox(runs, 'GBP 19,350.00')!
  // Without the code, and the box covers the whole printed "19,350.00", its ".00" included.
  expect(total.x).toBeCloseTo(0.6, 5)
  expect(total.w).toBeCloseTo(0.18, 5)
  expect(total.y).toBeCloseTo(0.8, 5)
  expect(findBox(runs, '2026-11-29')).toBeNull()
})

describe('findInRow (AC26)', () => {
  // Two rows that both print a "12", and a "12" in the header above them.
  const page: Run[] = [
    { str: 'Order 12', x: 0.1, y: 0.1, w: 0.16, h: 0.02 },
    { str: 'Refrigerated transport', x: 0.1, y: 0.4, w: 0.44, h: 0.02 },
    { str: '12', x: 0.6, y: 0.4, w: 0.04, h: 0.02 },
    { str: 'Pallet storage', x: 0.1, y: 0.45, w: 0.28, h: 0.02 },
    { str: '12', x: 0.6, y: 0.45, w: 0.04, h: 0.02 },
    { str: '95.00', x: 0.7, y: 0.45, w: 0.1, h: 0.02 },
  ]
  test("finds the value on the line of the row's first value that is printed", () => {
    expect(findInRow(page, '12', ['Pallet storage', '95.00'])!.y).toBeCloseTo(0.45)
    expect(findInRow(page, '12', ['Refrigerated transport'])!.y).toBeCloseTo(0.4)
    // A value of the row that is not printed is passed over.
    expect(findInRow(page, '12', [null, 'Not printed', 'Pallet storage'])!.y).toBeCloseTo(0.45)
  })
  test('falls back to the first match on the page without a line, or without the value on it', () => {
    expect(findInRow(page, '12', [])!.y).toBeCloseTo(0.1)
    expect(findInRow(page, '12', ['Not printed'])!.y).toBeCloseTo(0.1)
    expect(findInRow(page, 'Order', ['Pallet storage'])!.y).toBeCloseTo(0.1)
    expect(findInRow(page, null, ['Pallet storage'])).toBeNull()
  })
})
