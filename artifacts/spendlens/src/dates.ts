// Dates as the app writes them (en-IN). Months as "YYYY-MM" strings are in months.ts.

export const pad = (n: number) => String(n).padStart(2, '0')

/** "2026-11", "2026-11-05" or a date-time, read in local time (a bare ISO date would otherwise be read as UTC). */
const parse = (iso: string) => new Date(iso.length === 7 ? `${iso}-01T00:00:00` : iso.length === 10 ? `${iso}T00:00:00` : iso.replace(' ', 'T'))
const as = (o: Intl.DateTimeFormatOptions) => (iso: string) => parse(iso).toLocaleDateString('en-IN', o)

/** "5 Nov" */
export const dayMonth = as({ day: 'numeric', month: 'short' })
/** "Thu, 5 Nov" */
export const weekdayDate = as({ weekday: 'short', day: 'numeric', month: 'short' })
/** "Nov 26" */
export const monthYY = as({ month: 'short', year: '2-digit' })
const monthYYYY = as({ month: 'short', year: 'numeric' })
/** "Nov 2026", or a dash when there is no date. */
export const monthYear = (iso: string | null) => (iso ? monthYYYY(iso) : '—')
/** "5 Nov, 02:30 pm", or "never". */
export const dateTime = (iso: string | null) => (iso ? parse(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'never')

/** "5 min ago"; a date and time once it is over a day old, `none` when there is no usable time. */
export function ago(iso: string | null | undefined, none = 'never'): string {
  const mins = iso ? Math.round((Date.now() - new Date(iso).getTime()) / 60000) : NaN
  if (!iso || !Number.isFinite(mins)) return none
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins} min ago`
  const hrs = Math.round(mins / 60)
  return hrs < 24 ? `${hrs} h ago` : dateTime(iso)
}

/** A number of days from today in words: "today", "in 3 days", "2 days ago". */
export const inDays = (n: number) => (n === 0 ? 'today' : n === 1 ? 'tomorrow' : n > 1 ? `in ${n} days` : `${-n} day${n === -1 ? '' : 's'} ago`)
