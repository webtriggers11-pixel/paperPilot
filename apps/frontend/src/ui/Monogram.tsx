const LOOKS = ['bg-[#0f766e]', 'bg-[#6d28d9]', 'bg-[#1d4ed8]', 'bg-[#334155]']

/** The first letters of an organization on a colour that always stays the same for its ID. */
export function Monogram({ id, name, className = 'size-10 text-sm' }: { id: string; name: string; className?: string }) {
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
      className={`grid shrink-0 place-items-center font-bold text-[#fff] ${look} ${className}`}
    >
      {letters || '?'}
    </span>
  )
}
