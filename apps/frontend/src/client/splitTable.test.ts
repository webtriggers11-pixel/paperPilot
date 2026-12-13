import { describe, expect, test } from 'vitest'
import type { Box } from '../api/types'
import type { Run } from './findValue'
import { tableBox, tableDigital } from './fixtures/table-digital'
import { tableScanned } from './fixtures/table-scanned'
import { cellsOf, columnNames, joinWrapped, moveLine, nextTableName, pictureWidth, placeLine, rowsOf, suggestLines, wordsIn } from './splitTable'

/** The whole suggested split of an area, as the modal makes it when it opens. */
function split(runs: Run[], box: Box) {
  const rows = rowsOf(wordsIn(runs, box))
  const lines = suggestLines(rows, box)
  return { rows, lines, cells: cellsOf(rows, lines, box) }
}

const HARBOUR_PINE = [
  ['Description', 'Quantity', 'Unit price', 'Amount'],
  ['Refrigerated transport, Bristol to London', '12', '780.00', '9,360.00'],
  ['Pallet storage, November', '45', '95.00', '4,275.00'],
  ['Customs handling', '3', '310.00', '930.00'],
  ['Fuel surcharge', '1', '1,560.00', '1,560.00'],
]

const box: Box = { x: 0.1, y: 0.1, w: 0.8, h: 0.2 }
const run = (str: string, x: number, w: number, y = 0.15): Run => ({ str, x, y, w, h: 0.012 })

describe('the suggested split (AC3)', () => {
  test.each([
    ['table-digital', tableDigital],
    ['table-scanned', tableScanned],
  ])('the Harbour & Pine item table from %s: 4 columns, a heading row and 4 rows', (_, runs) => {
    const { rows, lines, cells } = split(runs, tableBox)
    expect(rows).toHaveLength(5)
    expect(lines).toHaveLength(3)
    // Each line sits in the middle of the gap before the next column's leftmost word.
    expect(lines[0]).toBeCloseTo((0.3866 + 0.4876) / 2, 3)
    expect(lines[1]).toBeCloseTo((0.55 + 0.6103) / 2, 3)
    expect(lines[2]).toBeCloseTo((0.685 + 0.8376) / 2, 3)
    expect(cells).toEqual(HARBOUR_PINE)
    const { names, data } = columnNames(joinWrapped(cells, true), true)
    expect(names).toEqual(['Description', 'Quantity', 'Unit price', 'Amount'])
    expect(data).toEqual(HARBOUR_PINE.slice(1))
  })

  test('runs whose centre is outside the drawn box are left out', () => {
    const words = wordsIn(tableDigital, tableBox).map((word) => word.text)
    expect(words).not.toContain('Harbour')
    expect(words).not.toContain('Subtotal')
    expect(words).not.toContain('16,125.00')
  })

  test('one word: 1 column, 1 row', () => {
    const { lines, cells } = split([run('Rate', 0.3, 0.04)], box)
    expect(lines).toEqual([])
    expect(cells).toEqual([['Rate']])
  })

  test('one line of 3 spaced words: 3 columns, 1 row', () => {
    const { lines, cells } = split([run('HSN', 0.2, 0.03), run('9965', 0.4, 0.04), run('18%', 0.6, 0.03)], box)
    expect(lines).toHaveLength(2)
    expect(lines[0]).toBeCloseTo(0.315)
    expect(lines[1]).toBeCloseTo(0.52)
    expect(cells).toEqual([['HSN', '9965', '18%']])
  })

  test('no words: no lines and no rows', () => {
    const { rows, lines, cells } = split([run('Elsewhere', 0.3, 0.08, 0.6)], box)
    expect(rows).toEqual([])
    expect(lines).toEqual([])
    expect(cells).toEqual([])
  })

  test('two words of one line touching: 1 column', () => {
    const { lines, cells } = split([run('Bristol', 0.3, 0.05), run('London', 0.35, 0.05)], box)
    expect(lines).toEqual([])
    expect(cells).toEqual([['Bristol London']])
  })

  test('a strip of exactly 1% of the page gets a line, a narrower one does not', () => {
    expect(suggestLines(rowsOf(wordsIn([run('a', 0.3, 0.05), run('b', 0.36, 0.05)], box)), box)).toEqual([expect.closeTo(0.355)])
    expect(suggestLines(rowsOf(wordsIn([run('a', 0.3, 0.05), run('b', 0.359, 0.05)], box)), box)).toEqual([])
  })

  test('a word of another row crossing a strip means no line there', () => {
    const runs = [run('one', 0.2, 0.05, 0.12), run('two', 0.4, 0.05, 0.12), run('Refrigerated-transport-Bristol', 0.2, 0.3, 0.15)]
    expect(split(runs, box).lines).toEqual([])
  })

  test('the empty space between a box edge and the first or last word gets no line', () => {
    expect(suggestLines(rowsOf(wordsIn([run('middle', 0.45, 0.1)], box)), box)).toEqual([])
  })
})

describe('rowsOf', () => {
  test('a word joins a line within half the median word height of its centre, and lines read left to right', () => {
    const words = wordsIn(
      [
        { str: 'right', x: 0.5, y: 0.2, w: 0.05, h: 0.01 },
        { str: 'left', x: 0.2, y: 0.204, w: 0.05, h: 0.01 },
        { str: 'below', x: 0.2, y: 0.2051, w: 0.05, h: 0.01 },
      ],
      box,
    )
    // "left" is 0.004 below "right" (within 0.005); the line's centre is then 0.207, and "below" at
    // 0.2101 is within it too. Move it to 0.213 and it starts a line of its own.
    expect(rowsOf(words).map((row) => row.map((word) => word.text))).toEqual([['left', 'below', 'right']])
    const apart = wordsIn(
      [
        { str: 'right', x: 0.5, y: 0.2, w: 0.05, h: 0.01 },
        { str: 'left', x: 0.2, y: 0.204, w: 0.05, h: 0.01 },
        { str: 'below', x: 0.2, y: 0.213, w: 0.05, h: 0.01 },
      ],
      box,
    )
    expect(rowsOf(apart).map((row) => row.map((word) => word.text))).toEqual([['left', 'right'], ['below']])
  })
})

describe('cellsOf', () => {
  test('a word goes in the column that holds its centre; an empty cell is empty text', () => {
    const rows = rowsOf(wordsIn([run('Total', 0.2, 0.05), run('16,125.00', 0.7, 0.07)], box))
    expect(cellsOf(rows, [0.3, 0.5, 0.65], box)).toEqual([['Total', '', '', '16,125.00']])
    // A line through a word: the word stays whole, on the side of its centre.
    expect(cellsOf(rows, [0.24], box)).toEqual([['Total', '16,125.00']])
  })
})

describe('joinWrapped (AC5)', () => {
  const heading = ['Description', 'Quantity', 'Unit price', 'Amount']

  test.each([
    [
      'a wrapped description joins the row above',
      [['Refrigerated transport, Bristol', '12', '780.00', '9,360.00'], ['to London', '', '', '']],
      [['Refrigerated transport, Bristol to London', '12', '780.00', '9,360.00']],
    ],
    [
      'a total in 2 of 4 columns is not joined: not fewer than half',
      [['Pallet storage', '45', '95.00', '4,275.00'], ['Total', '', '', '16,125.00']],
      [['Pallet storage', '45', '95.00', '4,275.00'], ['Total', '', '', '16,125.00']],
    ],
    [
      'a lone value under a column the row above fills is joined',
      [['Pallet storage', '45', '95.00', '4,275.00'], ['', '45', '', '']],
      [['Pallet storage', '45 45', '95.00', '4,275.00']],
    ],
    [
      'a value where the row above has none is not joined',
      [['Fuel', '1', '', '1,560.00'], ['', '', '310.00', '']],
      [['Fuel', '1', '', '1,560.00'], ['', '', '310.00', '']],
    ],
  ])('%s', (_, rows, joined) => {
    expect(joinWrapped([heading, ...rows], true)).toEqual([heading, ...joined])
  })

  test('the heading row is never joined, neither from the first data row nor into it', () => {
    expect(joinWrapped([['Description', 'Quantity', '', ''], ['Freight', '', '', '']], true)).toEqual([
      ['Description', 'Quantity', '', ''],
      ['Freight', '', '', ''],
    ])
    // Headings off, the first row is data and the next may join it.
    expect(joinWrapped([['Description', 'Quantity', '', ''], ['Freight', '', '', '']], false)).toEqual([['Description Freight', 'Quantity', '', '']])
  })

  test('a row joined into takes no more lines: the third line of a description stays its own row', () => {
    const rows = [heading, ['Refrigerated transport,', '12', '780.00', '9,360.00'], ['Bristol', '', '', ''], ['to London', '', '', '']]
    expect(joinWrapped(rows, true)).toEqual([heading, ['Refrigerated transport, Bristol', '12', '780.00', '9,360.00'], ['to London', '', '', '']])
  })

  test('tables of fewer than 3 columns are never joined', () => {
    const rows = [
      ['Freight', '100'],
      ['more', ''],
    ]
    expect(joinWrapped(rows, false)).toEqual(rows)
  })
})

describe('columnNames (AC5)', () => {
  test('headings on: the first row names the columns, trimmed; an empty one is Column N', () => {
    expect(columnNames([[' HSN ', '', 'Rate'], ['9965', '18%', '1,000']], true)).toEqual({
      names: ['HSN', 'Column 2', 'Rate'],
      data: [['9965', '18%', '1,000']],
    })
  })

  test('a heading is cut to 100 characters', () => {
    const { names } = columnNames([['x'.repeat(150)], ['1']], true)
    expect(names).toEqual(['x'.repeat(100)])
  })

  test('headings off: Column 1 to Column N, every row is data', () => {
    const cells = [
      ['HSN', 'Rate'],
      ['9965', '18%'],
    ]
    expect(columnNames(cells, false)).toEqual({ names: ['Column 1', 'Column 2'], data: cells })
  })

  test('no rows: no names', () => {
    expect(columnNames([], true)).toEqual({ names: [], data: [] })
  })
})

describe('placing and moving lines (AC4)', () => {
  // 1% of this box's width is 0.008.
  test('a line is added, kept sorted, at least 1% of the box width from edges and neighbours', () => {
    expect(placeLine([0.5], 0.3, box)).toEqual([0.3, 0.5])
    expect(placeLine([0.5], 0.508, box)).toEqual([0.5, 0.508])
    expect(placeLine([], 0.108, box)).toEqual([0.108])
    expect(placeLine([0.5], 0.505, box)).toBeNull()
    expect(placeLine([], 0.105, box)).toBeNull()
    expect(placeLine([], 0.895, box)).toBeNull()
    expect(placeLine([], 0.95, box)).toBeNull()
  })

  test('a move stops 1% of the box width short of its neighbours and the edges', () => {
    expect(moveLine([0.3, 0.5, 0.7], 1, 0.6, box)).toEqual([0.3, 0.6, 0.7])
    expect(moveLine([0.3, 0.5, 0.7], 1, 0.75, box)[1]).toBeCloseTo(0.692)
    expect(moveLine([0.3, 0.5, 0.7], 1, 0.1, box)[1]).toBeCloseTo(0.308)
    expect(moveLine([0.3, 0.5, 0.7], 0, 0, box)[0]).toBeCloseTo(0.108)
    expect(moveLine([0.3, 0.5, 0.7], 2, 1, box)[2]).toBeCloseTo(0.892)
  })
})

describe('nextTableName (AC5)', () => {
  test.each([
    [[], 'Table 1'],
    [['Table 1', 'Tax summary'], 'Table 2'],
    [['Table 2', 'Table 1', 'Table 4'], 'Table 3'],
  ])('with live tables %j the default name is %j', (labels, name) => {
    expect(nextTableName(labels)).toBe(name)
  })
})

describe('pictureWidth (AC14)', () => {
  test('as wide as the room, at most 1,600 px, and never so wide that the whole page passes 4,096 device pixels', () => {
    const wide = { x: 0, y: 0, w: 0.9, h: 0.2 }
    expect(pictureWidth(800, wide, 1)).toBe(800)
    expect(pictureWidth(3000, wide, 1)).toBe(1600)
    // A small area: the page is drawn width / 0.1 wide, so the area is held to 4,096 x 0.1 / ratio.
    const small = { x: 0.4, y: 0.4, w: 0.1, h: 0.05 }
    expect(pictureWidth(1200, small, 1)).toBe(409)
    expect(pictureWidth(1200, small, 2)).toBe(204)
    expect(pictureWidth(0, wide, 1)).toBe(0)
  })
})
