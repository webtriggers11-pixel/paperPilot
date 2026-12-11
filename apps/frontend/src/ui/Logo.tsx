/** A sheet of paper folded into a plane. Keep in step with public/favicon.svg. */
export function Logo({ className = 'size-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={className}>
      <path d="M2 14.5 30 3 13.5 18.5Z" fill="currentColor" />
      <path d="M30 3 22.5 28 13.5 18.5Z" fill="var(--color-teal)" />
      <path d="M13.5 18.5 12 27.5 17 22.2Z" fill="#7c3aed" />
    </svg>
  )
}
