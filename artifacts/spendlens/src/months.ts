import { pad } from './dates'
import { MONTHS } from './theme'

export const currentMonth = () => {
  const n = new Date()
  return `${n.getFullYear()}-${pad(n.getMonth() + 1)}`
}

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(y, m - 1 + delta, 1)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`
}

export const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`
