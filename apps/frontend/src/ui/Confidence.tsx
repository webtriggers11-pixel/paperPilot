import { CircleCheck, TriangleAlert } from 'lucide-react'
import { levelOf } from './confidence-level'

const TONES = {
  clear: { word: 'Clear', bar: 'bg-green', text: 'text-green-ink' },
  likely: { word: 'Likely', bar: 'bg-blue', text: 'text-blue' },
  check: { word: 'Check this', bar: 'bg-rose', text: 'text-rose-ink' },
}

/** Whether to look at a value again: the model doubted it or our checks found it wrong. */
export function Verdict({ check }: { check: boolean }) {
  const tone = check ? TONES.check : TONES.clear
  const Icon = check ? TriangleAlert : CircleCheck
  return (
    <span className={`flex items-center justify-end gap-1 text-sm font-bold whitespace-nowrap ${tone.text}`}>
      <Icon aria-hidden className="size-3.5" />
      {tone.word}
    </span>
  )
}

/**
 * How sure an older reading is: ten strokes, the number and a word.
 * A value to check also gets a warning sign and short strokes, so it stands out without colour.
 */
export function Confidence({ value, delay = null }: { value: number; delay?: number | null }) {
  const level = levelOf(value)
  const tone = TONES[level]
  const filled = Math.round(value / 10)
  return (
    <span className={`inline-flex flex-col items-start gap-1 ${tone.text}`}>
      <span aria-hidden className="flex h-4 items-end gap-[3px]">
        {Array.from({ length: 10 }, (_, stroke) => (
          <span
            key={stroke}
            className={`w-[5px] ${
              stroke >= filled ? 'h-1.5 bg-line' : `${tone.bar} ${level === 'check' ? 'h-2.5' : 'h-4'}`
            } ${delay === null ? '' : 'animate-fade [animation-fill-mode:backwards]'}`}
            style={delay === null ? undefined : { animationDelay: `${delay + stroke * 0.03}s` }}
          />
        ))}
      </span>
      <span className="flex items-center gap-1 text-sm font-bold whitespace-nowrap">
        {level === 'check' && <TriangleAlert aria-hidden className="size-3.5" />}
        {Math.round(value)}% {tone.word}
      </span>
    </span>
  )
}
