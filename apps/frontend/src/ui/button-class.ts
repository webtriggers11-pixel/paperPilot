const BASE =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-5 font-semibold whitespace-nowrap ' +
  'transition duration-150 active:scale-[0.97] aria-disabled:cursor-default aria-disabled:active:scale-100'

const VARIANTS = {
  /** The one main action on paper */
  primary: 'bg-teal-ink text-white hover:bg-[#0b5f58]',
  /** The one main action on the navy table */
  light: 'bg-mint text-navy shadow-[0_0_32px_rgb(45_212_191/0.35)] hover:bg-white',
  quiet: 'border border-line bg-white text-ink hover:border-slate',
  ghost: 'border border-navy-line text-white hover:border-mint hover:text-mint',
  danger: 'bg-rose-ink text-white hover:bg-[#9f1034]',
}

export type ButtonVariant = keyof typeof VARIANTS

/** Also for links that look like a button. */
export const buttonClass = (variant: ButtonVariant = 'primary') => `${BASE} ${VARIANTS[variant]}`
