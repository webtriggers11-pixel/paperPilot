/**
 * Splitting a drawn area of a PDF page into a table, in the browser (FEAT-011, AC3, AC4 and AC5).
 * Pure page geometry from the text runs the review page already reads: no model call.
 * Every position is a fraction of the page (origin top-left), column lines included.
 */
import type { Box } from '../api/types'
import { type Run, splitWords, type Word } from './findValue'

/** The narrowest empty strip between columns that gets a suggested line: 1% of the page width. */
const MIN_STRIP = 0.01
/** How close a line may come to a box edge or another line: 1% of the box width (AC4). */
const LINE_GAP = 0.01
/** Longest column name (AC5), as the server checks it. */
const NAME_LENGTH = 100
/** Room for rounding, so a strip or gap of exactly the limit counts. */
const EPSILON = 1e-9

const centreX = (word: Word) => word.x + word.w / 2
const centreY = (word: Word) => word.y + word.h / 2

/** The words of the runs whose centre is inside the box, the rule of `wordsInBox`. */
export function wordsIn(runs: Run[], box: Box): Word[] {
  return splitWords(runs).filter((word) => {
    const cx = centreX(word)
    const cy = centreY(word)
    return cx >= box.x && cx <= box.x + box.w && cy >= box.y && cy <= box.y + box.h
  })
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

/**
 * The printed lines, top to bottom, each left to right. A word joins a line when its vertical centre is
 * within half the median word height of the line's centre (the mean centre of the words in it so far).
 */
export function rowsOf(words: Word[]): Word[][] {
  if (!words.length) return []
  const reach = median(words.map((word) => word.h)) / 2
  const lines: { cy: number; words: Word[] }[] = []
  for (const word of [...words].sort((a, b) => centreY(a) - centreY(b))) {
    const line = lines.at(-1)
    if (line && Math.abs(centreY(word) - line.cy) <= reach + EPSILON) {
      line.words.push(word)
      line.cy = line.words.reduce((sum, each) => sum + centreY(each), 0) / line.words.length
    } else lines.push({ cy: centreY(word), words: [word] })
  }
  return lines.map((line) => line.words.sort((a, b) => centreX(a) - centreX(b)))
}

/**
 * Suggested column lines: the middle of every empty vertical strip that runs through all rows, is at
 * least 1% of the page wide, and touches neither box edge. Only gaps between words count, so the space
 * between a box edge and the first or last word never does, and a word crossing a strip means no line.
 */
export function suggestLines(rows: Word[][], box: Box): number[] {
  const spans = rows
    .flat()
    .map((word) => [Math.max(word.x, box.x), Math.min(word.x + word.w, box.x + box.w)] as const)
    .sort((a, b) => a[0] - b[0])
  const lines: number[] = []
  let right = spans[0]?.[1] ?? 0
  for (const [left, end] of spans.slice(1)) {
    if (left - right >= MIN_STRIP - EPSILON) lines.push((left + right) / 2)
    right = Math.max(right, end)
  }
  return lines
}

/** Each row's words in the column whose span holds the word's centre, joined by spaces; '' when empty. */
export function cellsOf(rows: Word[][], lines: number[], box: Box): string[][] {
  const edges = [...lines].filter((x) => x > box.x && x < box.x + box.w).sort((a, b) => a - b)
  return rows.map((row) => {
    const cells: string[][] = edges.map(() => []).concat([[]])
    for (const word of row) cells[edges.filter((x) => x <= centreX(word)).length].push(word.text)
    return cells.map((words) => words.join(' '))
  })
}

/**
 * "Join wrapped lines" (AC5), only for tables of 3 or more columns. A data row is joined to the row above
 * when every column where it has text, the row above also has text, and it has text in fewer than half
 * of the columns; each cell's text is added to the one above with a space. The heading row is never
 * joined, neither into nor from.
 *
 * "A row joined into is not joined again" is read as: a row takes at most one wrapped line. After B is
 * joined into A, the next row C is compared with A as it now is, but A takes nothing more, so C stays its
 * own row (and may itself take the row after it).
 */
export function joinWrapped(cells: string[][], headings: boolean): string[][] {
  const columns = Math.max(0, ...cells.map((row) => row.length))
  if (columns < 3) return cells.map((row) => [...row])
  const out: string[][] = []
  const joinedInto = new Set<number>()
  cells.forEach((row, index) => {
    const above = out.at(-1)
    const firstData = headings ? 1 : 0
    const filled = row.flatMap((text, column) => (text.trim() ? [column] : []))
    const joins =
      above !== undefined &&
      index > firstData &&
      !joinedInto.has(out.length - 1) &&
      filled.length > 0 &&
      filled.length < columns / 2 &&
      filled.every((column) => (above[column] ?? '').trim() !== '')
    if (joins) {
      for (const column of filled) above[column] = `${above[column]} ${row[column]}`
      joinedInto.add(out.length - 1)
    } else out.push([...row])
  })
  return out
}

const cut = (text: string) => Array.from(text.trim()).slice(0, NAME_LENGTH).join('').trim()

/**
 * The column names and the data rows. Headings on: the first row's cells, trimmed and cut to 100
 * characters, an empty one "Column N"; the rest is data. Off: "Column 1" to "Column N", every row data.
 */
export function columnNames(cells: string[][], headings: boolean): { names: string[]; data: string[][] } {
  const columns = Math.max(0, ...cells.map((row) => row.length))
  const numbered = Array.from({ length: columns }, (_, index) => `Column ${index + 1}`)
  if (!headings || !cells.length) return { names: numbered, data: cells }
  const [first, ...data] = cells
  return { names: numbered.map((fallback, index) => cut(first[index] ?? '') || fallback), data }
}

/** The lines with one more at `x`, sorted, or null when `x` is within 1% of the box width of an edge or line. */
export function placeLine(lines: number[], x: number, box: Box): number[] | null {
  const gap = LINE_GAP * box.w - EPSILON
  if (x < box.x + gap || x > box.x + box.w - gap) return null
  if (lines.some((line) => Math.abs(line - x) < gap)) return null
  return [...lines, x].sort((a, b) => a - b)
}

/** The sorted lines with line `index` moved towards `x`, stopping 1% of the box width short of its neighbours and the edges. */
export function moveLine(lines: number[], index: number, x: number, box: Box): number[] {
  const sorted = [...lines].sort((a, b) => a - b)
  const gap = LINE_GAP * box.w
  const low = (index > 0 ? sorted[index - 1] : box.x) + gap
  const high = (index < sorted.length - 1 ? sorted[index + 1] : box.x + box.w) - gap
  if (index < 0 || index >= sorted.length || low > high) return sorted
  sorted[index] = Math.min(Math.max(x, low), high)
  return sorted
}

/** "Table N", with N the lowest number none of `labels` (the live tables' names) uses. */
export function nextTableName(labels: string[]): string {
  const used = new Set(labels.map((label) => label.trim()))
  for (let number = 1; ; number++) if (!used.has(`Table ${number}`)) return `Table ${number}`
}

/** The device pixels per CSS pixel the area picture is drawn at: sharp, but at most 2. */
export const PIXEL_RATIO = () => Math.min(globalThis.devicePixelRatio || 1, 2)
/** The widest the area picture is shown, in CSS pixels (AC14). */
const MOST_WIDE = 1600
/** The largest canvas side, in device pixels: a small area of a big page must not make a huge canvas. */
const MOST_PIXELS = 4096

/**
 * How wide the area picture is shown, in CSS pixels: as wide as there is room for, at most 1,600, and no wider
 * than keeps the whole page's canvas (drawn `width / box.w` wide) within 4,096 device pixels.
 */
export function pictureWidth(room: number, box: Box, ratio = PIXEL_RATIO()): number {
  return Math.max(0, Math.floor(Math.min(room, MOST_WIDE, (MOST_PIXELS / ratio) * box.w)))
}

/** The server's limits for a made table (ADR-0027), said in the modal before anything is sent (AC6). */
export const LIMITS = { tables: 20, columns: 30, rows: 500, cells: 5_000, value: 2_000 }
