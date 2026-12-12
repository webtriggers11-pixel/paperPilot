export function fileSize(bytes: number) {
  if (bytes < 1_000_000) return `${Math.max(1, Math.round(bytes / 1000))} KB`
  return `${(bytes / 1_000_000).toFixed(1)} MB`
}

const cents = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 })
const fractions = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 4 })

/** US dollars. A read costs about a cent, so amounts under a dollar keep four decimals: "$0.0104". */
export function money(usd: number) {
  return (Math.abs(usd) < 1 ? fractions : cents).format(usd)
}

/** "12,480" */
export function count(value: number) {
  return Math.round(value).toLocaleString('en-GB')
}

/** "12 seconds", "6 hours": how long something takes, in the largest unit that still reads naturally. */
export function duration(seconds: number) {
  const [value, unit] =
    seconds < 90
      ? [Math.max(1, Math.round(seconds)), 'second']
      : seconds < 90 * 60
        ? [Math.round(seconds / 60), 'minute']
        : seconds < 48 * 3600
          ? [Math.round(seconds / 3600), 'hour']
          : [Math.round(seconds / 86_400), 'day']
  return `${value} ${unit}${value === 1 ? '' : 's'}`
}

const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
const full = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeStyle: 'short' })

/** "5 minutes ago" this week, the date before that. */
export function timeAgo(iso: string, now = Date.now()) {
  const minutes = Math.round((Date.parse(iso) - now) / 60_000)
  if (minutes > -1) return 'just now'
  if (minutes > -60) return relative.format(minutes, 'minute')
  if (minutes > -24 * 60) return relative.format(Math.round(minutes / 60), 'hour')
  if (minutes > -7 * 24 * 60) return relative.format(Math.round(minutes / (24 * 60)), 'day')
  return day.format(new Date(iso))
}

export const fullTime = (iso: string) => full.format(new Date(iso))
export const dayOf = (iso: string) => day.format(new Date(iso))

const regions = new Intl.DisplayNames('en', { type: 'region' })

export function countryName(code: string) {
  try {
    return regions.of(code) ?? code
  } catch {
    return code // not a region code at all
  }
}
