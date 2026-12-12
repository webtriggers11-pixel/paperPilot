/**
 * The look of every text box, list and date field, in all its states. Colour roles only, so dark mode follows (L-002):
 * the border is slate (over 3:1 against the field in both modes), ink on hover and focus, rose when the value is wrong,
 * and a disabled field is greyed out and says so to the pointer.
 */
export const FIELD =
  'w-full border border-slate bg-white text-ink transition-[border-color,background-color,box-shadow] duration-150 ' +
  'placeholder:text-slate enabled:hover:border-ink focus:border-ink ' +
  'aria-invalid:border-rose-ink aria-invalid:shadow-[inset_0_0_0_1px_var(--color-rose-ink)] ' +
  'disabled:cursor-not-allowed disabled:border-line disabled:bg-ground disabled:text-slate'

/** For text boxes only: a list is never typed into, so the browser counts it as read-only. */
export const TYPED = 'read-only:bg-ground read-only:enabled:hover:border-slate'
