// The local calendar day, the same day the app computes. A UTC day is another one for part of the
// evening or the morning.
const pad = (n: number) => String(n).padStart(2, '0')

export const localDay = (d: Date = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

export const daysAgo = (n: number) => {
  const d = new Date()
  d.setDate(d.getDate() - n)
  return d
}

/** Local noon as a UTC time, the anchor the app uses for a picked day. */
export const localNoon = (d: Date = new Date()) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12).toISOString()
