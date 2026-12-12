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

/**
 * Where `value` is first printed among the runs of one page, or null.
 * The runs are read as one text, so a value split over two runs is still found. A matched run's
 * width is shared out by character count, so the box covers only the matched characters.
 */
export function findBox(runs: Run[], value: string | null): Box | null {
  const needle = value === null ? '' : normaliseValue(value)
  if (!needle) return null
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
  const wanted = [...needle]
  const start = pieces.findIndex((_, at) => wanted.every((char, offset) => pieces[at + offset] === char))
  if (start < 0) return null

  // The first and last matched character in each run touched.
  const spans = new Map<number, [first: number, last: number]>()
  for (const [run, char] of from.slice(start, start + wanted.length)) {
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

/**
 * The words whose centre is inside the box, in reading order: top to bottom, then left to right.
 * Two words are on the same line when their vertical centres are within half a line height.
 */
export function wordsInBox(words: Word[], box: Box): string {
  const inside = words
    .map((word) => ({ word, cx: word.x + word.w / 2, cy: word.y + word.h / 2 }))
    .filter(({ cx, cy }) => cx >= box.x && cx <= box.x + box.w && cy >= box.y && cy <= box.y + box.h)
    .sort((a, b) => a.cy - b.cy)
  const lines: { cy: number; h: number; words: typeof inside }[] = []
  for (const entry of inside) {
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
