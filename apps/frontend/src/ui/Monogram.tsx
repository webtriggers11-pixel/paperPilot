const LOOKS = [
  'from-[#14b8a6] to-[#0f766e]',
  'from-[#8b5cf6] to-[#5b21b6]',
  'from-[#3b82f6] to-[#1e40af]',
  'from-[#0891b2] to-[#155e75]',
]

/** The first letters of an organization on a colour that always stays the same for its ID. */
export function Monogram({ id, name, className = 'size-11 text-base' }: { id: string; name: string; className?: string }) {
  const look = LOOKS[[...id].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 9973, 7) % LOOKS.length]
  const letters = name
    .split(/\s+/)
    .filter((word) => /^\p{L}|^\p{N}/u.test(word))
    .slice(0, 2)
    .map((word) => [...word][0].toUpperCase())
    .join('')
  return (
    <span
      aria-hidden
      className={`grid shrink-0 place-items-center rounded-xl bg-linear-to-br font-extrabold tracking-tight text-[#fff] shadow-[inset_0_1px_0_rgb(255_255_255/0.3)] ${look} ${className}`}
    >
      {letters || '?'}
    </span>
  )
}
