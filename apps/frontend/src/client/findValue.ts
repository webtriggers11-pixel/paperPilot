/**
 * Finding a value on a page of the PDF, in the browser (FEAT-010, AC14 and AC18).
 * The same normalisation as the server's `invoices/pages.py`; both test suites share its vectors.
 */
import type { Box } from '../api/types'

/** One piece of text as pdf.js gives it, placed as fractions of its page (origin top-left). */
export type Run = { str: string; x: number; y: number; w: number; h: number }
/** One printed word, placed as fractions of its page (origin top-left). */
export type Word = { text: string; x: number; y: number; w: number; h: number }

/** Left out when comparing: whitespace, thousands separators and currency symbols. */
const IGNORED = /[\s,₹$€£¥]/gu

/** Case folded, without whitespace, `,` or currency symbols: how page text is compared. */
export const normalise = (text: string) => text.toLowerCase().replace(IGNORED, '')

/** As `normalise`, and a trailing `.00` is dropped: how a value is compared with page text. */
export const normaliseValue = (value: string) => normalise(value).replace(/\.00$/, '')

const CODE = String.raw`(?:gbp|inr|usd|eur|rs\.?|[₹$€£])`
const CURRENCY = new RegExp(String.raw`^${CODE}\s*|\s*${CODE}$`, 'giu')
const AMOUNT = /^\d[\d,.\s]*$/
const ISO = /^(\d{4})-(\d{1,2})-(\d{1,2})$/
const DAY_FIRST = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})$/
const MONTHS = 'january february march april may june july august september october november december'.split(' ')

/** A value written as a date: `2026-11-28`, or day first as `28/11/2026` (or `-`, `.`). */
function asDate(value: string): [year: number, month: number, day: number] | null {
  let parts: number[]
  const iso = ISO.exec(value)
  const dayFirst = DAY_FIRST.exec(value)
  if (iso) parts = [Number(iso[1]), Number(iso[2]), Number(iso[3])]
  else if (dayFirst) {
    const year = Number(dayFirst[3])
    parts = [year < 100 ? year + 2000 : year, Number(dayFirst[2]), Number(dayFirst[1])]
  } else return null
  const [year, month, day] = parts
  const real = new Date(Date.UTC(year, month - 1, day))
  return real.getUTCFullYear() === year && real.getUTCMonth() === month - 1 && real.getUTCDate() === day ? [year, month, day] : null
}

const ordinal = (day: number) =>
  `${day}${day % 100 >= 10 && day % 100 <= 20 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[day % 10] ?? 'th'}`
const two = (n: number) => String(n).padStart(2, '0')

/** The usual ways an invoice prints a date (AC22), not yet normalised. The same order as `pages.py`. */
function printedDates([year, month, day]: [number, number, number]): string[] {
  const years = [String(year), two(year % 100)]
  const days = [String(day), two(day)]
  const months = [String(month), two(month)]
  const full = MONTHS[month - 1]
  const names = [full, full.slice(0, 3), ...(month === 9 ? ['sept'] : [])]
  const forms = [`${year}-${two(month)}-${two(day)}`]
  for (const d of days) for (const m of months) for (const sep of '/-.') for (const y of years) forms.push(`${d}${sep}${m}${sep}${y}`)
  for (const d of days) for (const m of months) forms.push(`${m}/${d}/${years[0]}`)
  for (const name of names)
    for (const d of [...days, ordinal(day)]) {
      forms.push(...years.map((y) => `${d} ${name} ${y}`), ...years.map((y) => `${d}-${name}-${y}`), `${name} ${d}, ${years[0]}`)
    }
  return forms
}

/**
 * The normalised texts that count as `value` on a page, the exact one first (AC22). A date also
 * matches its usual printed forms; an amount also matches without a currency code or sign before or
 * after it. The same as `value_variants` in `pages.py`, through the plan's shared vectors.
 */
export function valueVariants(value: string): string[] {
  const text = value.trim()
  const forms = [text]
  // Only a number keeps its meaning without the code: "Traders" does not end in rupees.
  const bare = text.replace(CURRENCY, '')
  if (bare !== text && AMOUNT.test(bare)) forms.push(bare)
  const when = asDate(text)
  if (when) forms.push(...printedDates(when))
  return [...new Set(forms.map(normaliseValue))].filter(Boolean)
}

/**
 * Where `value` is first printed among the runs of one page, or null.
 * The runs are read as one text, so a value split over two runs is still found. A matched run's
 * width is shared out by character count, so the box covers only the matched characters.
 */
export function findBox(runs: Run[], value: string | null): Box | null {
  const needles = value === null ? [] : valueVariants(value)
  if (!needles.length) return null
  // Every normalised character, and the run and character it came from.
  let text = ''
  const from: [run: number, char: number][] = []
  runs.forEach((run, index) => {
    ;[...run.str].forEach((char, position) => {
      for (const piece of normalise(char)) {
        text += piece
        from.push([index, position])
      }
    })
  })
  // Compare by code unit positions: `text` was built one piece at a time, as was `from`.
  const pieces = [...text]
  // The first needle printed anywhere on the page wins: the exact value before its other forms.
  let wanted: string[] = []
  let start = -1
  for (const needle of needles) {
    wanted = [...needle]
    start = pieces.findIndex((_, at) => wanted.every((char, offset) => pieces[at + offset] === char))
    if (start >= 0) break
  }
  if (start < 0) return null
  // A value is compared without its ".00", but the box covers the whole printed amount.
  const end = start + wanted.length + (pieces.slice(start + wanted.length, start + wanted.length + 3).join('') === '.00' ? 3 : 0)

  // The first and last matched character in each run touched.
  const spans = new Map<number, [first: number, last: number]>()
  for (const [run, char] of from.slice(start, end)) {
    const span = spans.get(run)
    spans.set(run, span ? [Math.min(span[0], char), Math.max(span[1], char)] : [char, char])
  }
  let left = 1
  let top = 1
  let right = 0
  let bottom = 0
  for (const [index, [first, last]] of spans) {
    const run = runs[index]
    const length = [...run.str].length
    left = Math.min(left, run.x + (run.w * first) / length)
    right = Math.max(right, run.x + (run.w * (last + 1)) / length)
    top = Math.min(top, run.y)
    bottom = Math.max(bottom, run.y + run.h)
  }
  return clamp({ x: left, y: top, w: right - left, h: bottom - top })
}

/** Keeps a box on its page. */
function clamp({ x, y, w, h }: Box): Box {
  const left = Math.min(Math.max(x, 0), 1)
  const top = Math.min(Math.max(y, 0), 1)
  return { x: left, y: top, w: Math.min(w, 1 - left), h: Math.min(h, 1 - top) }
}

/** The words of the runs, each placed by its share of its run's characters. */
export function splitWords(runs: Run[]): Word[] {
  return runs.flatMap((run) => {
    const chars = [...run.str]
    const words: Word[] = []
    let start = -1
    chars.forEach((char, index) => {
      const space = /\s/u.test(char)
      if (!space && start < 0) start = index
      if (start >= 0 && (space || index === chars.length - 1)) {
        const end = space ? index : index + 1
        words.push({
          text: chars.slice(start, end).join(''),
          x: run.x + (run.w * start) / chars.length,
          y: run.y,
          w: (run.w * (end - start)) / chars.length,
          h: run.h,
        })
        start = -1
      }
    })
    return words
  })
}

/** A point is inside the box, edges included. */
export const inside = (box: Box, x: number, y: number) => x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h

/**
 * The words whose centre is inside the box, in reading order: top to bottom, then left to right.
 * Two words are on the same line when their vertical centres are within half a line height.
 */
export function wordsInBox(words: Word[], box: Box): string {
  const found = words
    .map((word) => ({ word, cx: word.x + word.w / 2, cy: word.y + word.h / 2 }))
    .filter(({ cx, cy }) => inside(box, cx, cy))
    .sort((a, b) => a.cy - b.cy)
  const lines: { cy: number; h: number; words: typeof found }[] = []
  for (const entry of found) {
    const line = lines.at(-1)
    if (line && Math.abs(entry.cy - line.cy) <= line.h / 2) line.words.push(entry)
    else lines.push({ cy: entry.cy, h: entry.word.h, words: [entry] })
  }
  return lines
    .flatMap((line) => line.words.sort((a, b) => a.cx - b.cx))
    .map(({ word }) => word.text)
    .join(' ')
}

/** Longest key the API accepts: `[a-z][a-z0-9_]{0,63}`. */
const KEY_LENGTH = 64

/**
 * A key for a label a person typed, as the server's `answer.snake` makes one, that is not in `taken`.
 * A key starting with a digit gets `field_` in front; a taken one gets `_2`, `_3`... at the end.
 */
export function keyFromLabel(label: string, taken: Iterable<string> = []): string {
  const used = new Set(taken)
  let base = label.toLowerCase().match(/[a-z0-9]+/g)?.join('_') ?? 'value'
  if (!/^[a-z]/.test(base)) base = `field_${base}`
  base = base.slice(0, KEY_LENGTH)
  if (!used.has(base)) return base
  for (let number = 2; ; number++) {
    const suffix = `_${number}`
    const key = `${base.slice(0, KEY_LENGTH - suffix.length)}${suffix}`
    if (!used.has(key)) return key
  }
}

/**
 * Where a line-item cell's `value` is printed on its row's page (AC26). The row's other values, in column
 * order, are `anchors`: the first one found marks the row's band on the page (its height, and half again
 * above and below), and `value` is looked for among the runs whose middle is in that band. So a "12" in a
 * quantity column is its own row's, not another "12" higher up. Without a band or a match there, the first
 * match on the page.
 */
export function findInRow(runs: Run[], value: string | null, anchors: (string | null)[]): Box | null {
  for (const anchor of anchors) {
    const line = findBox(runs, anchor)
    if (!line) continue
    const top = line.y - line.h / 2
    const bottom = line.y + line.h * 1.5
    const band = runs.filter((run) => run.y + run.h / 2 >= top && run.y + run.h / 2 <= bottom)
    const found = findBox(band, value)
    if (found) return found
    break
  }
  return findBox(runs, value)
}
