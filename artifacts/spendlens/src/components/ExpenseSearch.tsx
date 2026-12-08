import { useEffect, useMemo, useRef, useState } from 'react'
import { expensesCsvUrl, getCategories, searchExpenses, type Category, type ExpenseFilter, type ExpenseHit, type ExpenseSearch as Found } from '../api'
import { currentMonth, shiftMonth } from '../months'
import { F, T, fmtFull } from '../theme'
import { IconDownload, IconSearch } from './icons'
import { btn, input, label, Modal, Skeleton } from './ui'

type Range = 'all' | 'month' | 'quarter' | 'year' | 'custom'
const RANGES: { id: Range; label: string }[] = [
  { id: 'all', label: 'All time' }, { id: 'month', label: 'This month' }, { id: 'quarter', label: 'Last 3 months' },
  { id: 'year', label: 'This year' }, { id: 'custom', label: 'Dates…' },
]
const lastDay = (month: string) => `${month}-${String(new Date(Number(month.slice(0, 4)), Number(month.slice(5)), 0).getDate()).padStart(2, '0')}`

function datesOf(range: Range, from: string, to: string): { from?: string; to?: string } {
  const m = currentMonth()
  if (range === 'month') return { from: `${m}-01`, to: lastDay(m) }
  if (range === 'quarter') return { from: `${shiftMonth(m, -2)}-01`, to: lastDay(m) }
  if (range === 'year') return { from: `${m.slice(0, 4)}-01-01`, to: `${m.slice(0, 4)}-12-31` }
  if (range === 'custom') return { from: from || undefined, to: to || undefined }
  return {}
}
const dateText = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })

/** Find an expense in any month: by a word in its note, its category or sub-category, or its exact amount, narrowed by
 *  category and dates. Picking a row opens that day on the sheet. The same filter can be downloaded as a CSV. */
export default function ExpenseSearch({ onClose, onPick }: { onClose: () => void; onPick: (hit: ExpenseHit) => void }) {
  const [q, setQ] = useState('')
  const [range, setRange] = useState<Range>('all')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [categoryId, setCategoryId] = useState(0)
  const [cats, setCats] = useState<Category[]>([])
  const [found, setFound] = useState<Found | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const turn = useRef(0)

  useEffect(() => { getCategories().then(setCats).catch(() => {}) }, [])
  const filter: ExpenseFilter = useMemo(() => ({ q, category_id: categoryId || undefined, ...datesOf(range, from, to) }), [q, categoryId, range, from, to])
  const narrowed = !!(q.trim() || filter.from || filter.to || filter.category_id)

  // Search as the filter settles; an answer that arrives after a newer question is dropped.
  useEffect(() => {
    if (!narrowed) { setFound(null); setError(''); setBusy(false); return }
    const mine = ++turn.current
    setBusy(true)
    const timer = window.setTimeout(() => {
      searchExpenses(filter)
        .then(r => { if (turn.current === mine) { setFound(r); setError('') } })
        .catch(e => { if (turn.current === mine) setError(e.message) })
        .finally(() => { if (turn.current === mine) setBusy(false) })
    }, 220)
    return () => window.clearTimeout(timer)
  }, [filter, narrowed])

  const chip = (on: boolean) => ({
    border: 'none', cursor: 'pointer', borderRadius: 7, padding: '5px 10px', fontSize: F.sm, fontWeight: 600,
    background: on ? T.accent : T.surface2, color: on ? '#fff' : T.muted,
  } as const)

  return (
    <Modal title="Search expenses" onClose={onClose} width={640} guard={false}>
      <div style={{ position: 'relative', marginBottom: 10 }}>
        <IconSearch size={16} style={{ position: 'absolute', left: 11, top: 11, color: T.muted }} />
        <input autoFocus style={{ ...input, paddingLeft: 34, fontSize: F.md, padding: '9px 10px 9px 34px' }} placeholder="A word in the note, a category, or an amount such as 4200"
          aria-label="Search" value={q} onChange={e => setQ(e.target.value)} />
      </div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
        {RANGES.map(r => <button key={r.id} type="button" aria-pressed={range === r.id} style={chip(range === r.id)} onClick={() => setRange(r.id)}>{r.label}</button>)}
        <select aria-label="Category" style={{ ...input, width: 'auto', maxWidth: 200, padding: '5px 8px', marginLeft: 'auto' }} value={categoryId} onChange={e => setCategoryId(Number(e.target.value))}>
          <option value={0}>Any category</option>
          {cats.map(c => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}
        </select>
      </div>
      {range === 'custom' && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 10, fontSize: F.sm, color: T.muted }}>
          <input type="date" aria-label="From" style={{ ...input, width: 'auto' }} value={from} max={to || undefined} onChange={e => setFrom(e.target.value)} />
          to
          <input type="date" aria-label="To" style={{ ...input, width: 'auto' }} value={to} min={from || undefined} onChange={e => setTo(e.target.value)} />
        </div>
      )}

      <div style={{ minHeight: 220, maxHeight: '52vh', overflowY: 'auto', margin: '0 -8px', padding: '0 8px', borderTop: `1px solid ${T.hairline}` }}>
        {error ? <div role="alert" style={{ color: T.negative, fontSize: F.sm, padding: '14px 0' }}>{error}</div>
          : !narrowed ? <div style={{ color: T.muted, fontSize: F.sm, padding: '14px 0', lineHeight: 1.6 }}>Type a word or an amount, or pick a period or a category. The search covers every month.</div>
            : !found ? <div style={{ display: 'grid', gap: 14, padding: '14px 0' }}><Skeleton w="80%" /><Skeleton w="66%" /><Skeleton w="74%" /></div>
              : found.results.length === 0 ? <div style={{ color: T.muted, fontSize: F.sm, padding: '14px 0' }}>Nothing matches.</div>
                : found.results.map(h => (
                  <button key={h.id} type="button" className="row-hover plain" onClick={() => onPick(h)} title="Open this day on the sheet"
                    style={{ display: 'grid', gridTemplateColumns: '92px minmax(0, 1fr) auto', gap: 12, alignItems: 'center', width: '100%', padding: '9px 8px', border: 'none', borderBottom: `1px solid ${T.hairline}`, borderRadius: 6, background: 'transparent', color: T.text, textAlign: 'left', cursor: 'pointer', font: 'inherit' }}>
                    <span style={{ fontSize: F.sm, color: T.muted, fontVariantNumeric: 'tabular-nums' }}>{dateText(h.date)}</span>
                    <span style={{ minWidth: 0 }}>
                      <span style={{ display: 'block', fontSize: F.md, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {h.icon} {h.category}{h.subcategory && <span style={{ color: T.muted }}> › {h.subcategory}</span>}
                      </span>
                      {h.note && <span style={{ display: 'block', fontSize: F.sm, color: T.muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{h.note}</span>}
                    </span>
                    <b style={{ fontSize: F.md, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{h.amount < 0 ? '-' : ''}{fmtFull(h.amount)}</b>
                  </button>
                ))}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', paddingTop: 12, borderTop: `1px solid ${T.hairline}` }}>
        <div style={{ fontSize: F.sm, color: T.muted, opacity: busy ? 0.6 : 1 }} aria-live="polite">
          {found && narrowed ? <>
            <span style={label}>{found.count} {found.count === 1 ? 'expense' : 'expenses'}</span>
            <b style={{ color: T.text, fontWeight: 600, marginLeft: 8, fontVariantNumeric: 'tabular-nums' }}>{fmtFull(found.total)}</b>
            {found.truncated && <span> · showing the newest {found.results.length}</span>}
          </> : narrowed ? 'Searching…' : ''}
        </div>
        <div style={{ flex: 1 }} />
        <a href={expensesCsvUrl(filter)} title={narrowed ? 'Download every match as a CSV' : 'Download every expense as a CSV'}
          style={{ ...btn(), textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <IconDownload size={14} /> {narrowed ? 'Export matches' : 'Export all'}
        </a>
        <button type="button" style={btn()} onClick={onClose}>Close</button>
      </div>
    </Modal>
  )
}
