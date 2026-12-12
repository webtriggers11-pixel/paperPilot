const BASE =
  'inline-flex min-h-11 items-center justify-center gap-2 px-5 font-bold whitespace-nowrap ' +
  'transition-[transform,background-color,border-color,color] duration-150 ease-land active:scale-[0.97] aria-disabled:cursor-default aria-disabled:active:scale-100 ' +
  'disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100'

const VARIANTS = {
  /** The one main action */
  primary: 'sign pr-8 text-accent-ink [--sign:var(--color-accent)]',
  quiet: 'border border-navy bg-white text-navy hover:bg-navy hover:text-white',
  ghost: 'border border-mist text-[#fff] hover:border-[#fff]',
  danger: 'bg-rose-ink text-white hover:bg-[#9f1034]',
}

export type ButtonVariant = keyof typeof VARIANTS

/** Also for links that look like a button. */
export const buttonClass = (variant: ButtonVariant = 'primary') => `${BASE} ${VARIANTS[variant]}`
