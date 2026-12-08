import { useCallback, useEffect, useMemo, useState } from 'react'
import { createHolding, deleteHolding, getExposure, getHoldingColumns, getHoldingGroups, getHoldings, getPortfolioKpis, portfolioCsvUrl, refreshPrices, updateHolding, type ColumnLayout, type ExposureData, type PortfolioKpis, type Holding, type HoldingGroup } from '../api'
import { F, T, fmtFull } from '../theme'
import { displayName } from '../names'
import { monthYear } from '../dates'
import { layoutColumns, tagsOf, td, type SortKey } from './holdingColumns'
import { btn, card, input, Modal } from './ui'
import { paletteAt } from '../cardColors'
import HoldingsKpis, { Allocation } from './HoldingsKpis'
import AllocationTab from './AllocationTab'
import OutlookTab from './OutlookTab'
import { useNarrow } from '../useNarrow'
import HoldingsSide from './HoldingsSide'
import HoldingDialog, { OTHER } from './HoldingDialog'

const grpOf = (h: Holding) => h.grp || OTHER

export type HoldingsTab = 'portfolio' | 'allocation' | 'outlook'

export default function Holdings({ tab }: { tab: HoldingsTab }) {
  const [holdings, setHoldings] = useState<Holding[]>([])
  const [error, setError] = useState('')
  const [group, setGroup] = useState('ALL')
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'present', dir: -1 })
  const [open, setOpen] = useState<Set<string> | null>(null) // null = default (largest group open)
  const [editing, setEditing] = useState<Holding | 'new' | null>(null)
  const [deleting, setDeleting] = useState<Holding | null>(null)
  const [groupNames, setGroupNames] = useState<string[]>([])
  const [groupInfo, setGroupInfo] = useState<HoldingGroup[]>([])
  const [layout, setLayout] = useState<ColumnLayout>({ order: [], hidden: [] })
  const [kpis, setKpis] = useState<PortfolioKpis | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [ex, setEx] = useState<ExposureData | null>(null)
  const narrow = useNarrow()
  const stacked = useNarrow(1040)   // the side column drops below the table on small screens

  const load = useCallback(() => {
    getHoldings().then(h => { setHoldings(h); setError('') }).catch(e => setError(e.message))
    getHoldingGroups().then(g => { setGroupNames(g.groups.map(x => x.name)); setGroupInfo(g.groups) }).catch(() => {})
    getHoldingColumns().then(setLayout).catch(() => {})
  }, [])
  // the KPI call also applies due SIPs and stores today's snapshot, so it follows the holdings rather than running on its own
  useEffect(() => { getPortfolioKpis().then(setKpis).catch(() => {}); getExposure().then(setEx).catch(() => {}) }, [holdings])
  useEffect(load, [load])
  const run = (p: Promise<unknown>) => p.then(load).catch(e => setError(e.message))

  const totals = useMemo(() => {
    const invested = holdings.reduce((s, h) => s + h.invested, 0)
    const present = holdings.reduce((s, h) => s + h.present, 0)
    const sip = holdings.reduce((s, h) => s + (h.sip_amount || 0), 0)
    return { invested, present, sip, pnl: present - invested, pct: invested ? ((present - invested) / invested) * 100 : 0 }
  }, [holdings])

  const allTags = useMemo(() => [...new Set(holdings.flatMap(tagsOf))].sort((a, b) => a.localeCompare(b)), [holdings])

  // groups ordered by value, each with its own totals
  const groups = useMemo(() => {
    const m = new Map<string, Holding[]>()
    holdings.forEach(h => m.set(grpOf(h), [...(m.get(grpOf(h)) ?? []), h]))
    return [...m.entries()].map(([name, items]) => {
      const invested = items.reduce((s, h) => s + h.invested, 0)
      const present = items.reduce((s, h) => s + h.present, 0)
      return { name, items, invested, present, pl: present - invested, pct: invested ? ((present - invested) / invested) * 100 : 0 }
    }).sort((a, b) => b.present - a.present)
  }, [holdings])

  // only things you can act on
  const notes = useMemo(() => {
    const out: string[] = []
    const nm = (h: Holding) => displayName(h).name
    holdings.filter(h => totals.present && h.present / totals.present > 0.15)
      .forEach(h => out.push(`${nm(h)} is ${((h.present / totals.present) * 100).toFixed(0)}% of your portfolio`))
    const losers = holdings.filter(h => h.asset_type === 'EQ' && h.pl_pct < -25)
    if (losers.length) out.push(`${losers.length} stock${losers.length > 1 ? 's' : ''} down more than 25%: ${losers.map(nm).join(', ')}`)
    const today = new Date().toISOString().slice(0, 10)
    const soon = new Date(Date.now() + 90 * 864e5).toISOString().slice(0, 10)
    holdings.filter(h => h.maturity && h.maturity <= soon && h.present > 0).sort((a, b) => a.maturity.localeCompare(b.maturity))
      .forEach(h => out.push(`${nm(h).split(' - ')[0]} ${h.maturity < today ? 'matured' : 'matures'} ${monthYear(h.maturity)}${h.maturity < today ? ' – renew or update its value' : ''}`))
    return out
  }, [holdings, totals.present])

  const q = search.trim().toLowerCase()
  const visibleGroups = groups
    .filter(g => group === 'ALL' || g.name === group)
    .map(g => {
      const rows = g.items.filter(h => !q || h.name.toLowerCase().includes(q) || h.sector.toLowerCase().includes(q) || h.ticker.toLowerCase().includes(q) || (h.tags || '').toLowerCase().includes(q))
        .sort((a, b) => (sort.key === 'name' ? a.name.localeCompare(b.name) : a[sort.key] - b[sort.key]) * sort.dir)
      return { ...g, rows }
    })
    .filter(g => g.rows.length)

  const isOpen = (name: string) => (q || group !== 'ALL') ? true : open ? open.has(name) : name === groups[0]?.name
  const toggle = (name: string) => {
    const cur = open ?? new Set(groups.slice(0, 1).map(g => g.name))
    const next = new Set(cur)
    next.has(name) ? next.delete(name) : next.add(name)
    setOpen(next)
  }
  const allOpen = open !== null && open.size === groups.length
  const setSortKey = (key: SortKey) => setSort(s => (s.key === key ? { key, dir: (-s.dir) as 1 | -1 } : { key, dir: key === 'name' ? 1 : -1 }))

  const thStyle: React.CSSProperties = { padding: '10px 14px', fontSize: F.xs, fontWeight: 600, letterSpacing: 0.6, textTransform: 'uppercase', textAlign: 'right', whiteSpace: 'nowrap', userSelect: 'none' }
  const arrow = (k?: SortKey) => (k && sort.key === k ? (sort.dir === 1 ? ' ↑' : ' ↓') : '')
  const allRows = visibleGroups.flatMap(g => g.rows)
  // a group leaves a column empty; when every group on screen does, the column goes too
  const hiddenIn = (key: string, group: string) => !!groupInfo.find(x => x.name === group)?.hidden_columns.includes(key)
  const cols = layoutColumns(layout).filter(c => c.locked || !visibleGroups.length || !visibleGroups.every(g => hiddenIn(c.key, g.name))).filter(c => (!narrow || !c.wide) && (!c.when || c.when(allRows)))

  return (
    <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', gap: '8px 14px', alignItems: 'center', flexWrap: 'wrap' }}>
        <h1 style={{ fontSize: F.lg, fontWeight: 700 }}>Holdings</h1>
        {kpis && kpis.prices.auto_count > 0 && (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: F.sm, color: T.muted, border: `1px solid ${T.border}`, background: T.surface, borderRadius: 999, padding: '4px 10px' }}>
            <i style={{ width: 7, height: 7, borderRadius: '50%', background: T.positive }} />
            {kpis.prices.auto_count} holdings priced daily{kpis.prices.last_ok ? ` · updated ${new Date(kpis.prices.last_ok).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}` : ''}
          </span>
        )}
        <div style={{ flex: 1 }} />
        {error && <span style={{ color: T.negative, fontSize: F.sm }}>{error}</span>}
        <button style={{ ...btn(), opacity: refreshing ? 0.6 : 1 }} disabled={refreshing}
          onClick={() => { setRefreshing(true); refreshPrices().then(load).catch(e => setError(e.message)).finally(() => setRefreshing(false)) }}>{refreshing ? 'Refreshing…' : 'Refresh prices'}</button>
        <a href={portfolioCsvUrl} style={{ ...btn(), textDecoration: 'none' }}>↓ CSV</a>
        <button style={btn(true)} onClick={() => setEditing('new')}>+ Add</button>
      </div>

      <HoldingsKpis k={kpis} ex={ex} holdings={holdings} totals={totals} />

      {tab === 'allocation' && <AllocationTab k={kpis} />}
      {tab === 'outlook' && <OutlookTab k={kpis} />}

      {tab === 'portfolio' && (
      <div style={{ display: 'grid', gridTemplateColumns: stacked ? 'minmax(0, 1fr)' : 'minmax(0, 1fr) 300px', gap: 16, alignItems: 'start' }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
      {ex && ex.total > 0 && <Allocation ex={ex} />}

      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        {['ALL', ...groups.map(g => g.name)].map(name => {
          const active = group === name
          const n = name === 'ALL' ? holdings.length : groups.find(g => g.name === name)!.items.length
          // A group keeps its colour by its place in the Admin list of groups, so it is the same whatever the filter.
          const color = paletteAt(Math.max(groupNames.indexOf(name), 0) + (groupNames.includes(name) ? 0 : groups.findIndex(g => g.name === name) + groupNames.length))
          return (
            <button key={name} onClick={() => setGroup(name)} style={{
              display: 'inline-flex', alignItems: 'center', gap: 8, padding: '7px 8px 7px 14px', borderRadius: 10, fontSize: F.sm, fontWeight: 600, cursor: 'pointer', border: 'none',
              background: active ? T.accent : T.surface2, color: active ? '#fff' : T.text,
            }}>
              {name !== 'ALL' && <i style={{ width: 9, height: 9, borderRadius: '50%', background: active ? '#fff' : color }} />}
              {name === 'ALL' ? 'All' : name}
              <span style={{ minWidth: 22, textAlign: 'center', padding: '1px 7px', borderRadius: 7, fontSize: F.sm, fontWeight: 600, background: active ? 'rgba(255,255,255,.22)' : T.border, color: active ? '#fff' : T.muted }}>{n}</span>
            </button>
          )
        })}
        <div style={{ flex: 1 }} />
        <input style={{ ...input, width: 170 }} placeholder="Search name, ticker, tag…" value={search} onChange={e => setSearch(e.target.value)} />
        {group === 'ALL' && !q && <button style={btn()} onClick={() => setOpen(allOpen ? new Set() : new Set(groups.map(g => g.name)))}>{allOpen ? 'Collapse all' : 'Expand all'}</button>}
      </div>

      <div style={{ ...card, overflowX: 'auto' }}>
        <table style={{ borderCollapse: 'collapse', width: '100%', minWidth: narrow ? 520 : 720 }}>
          <thead>
            <tr>
              {cols.map(c => (
                <th key={c.key} style={{ ...thStyle, textAlign: c.align || 'right' }}>
                  {c.heads.map(hd => (
                    <span key={hd.label} title={hd.title} onClick={hd.sort ? () => setSortKey(hd.sort!) : undefined}
                      style={{ display: 'block', cursor: hd.sort ? 'pointer' : undefined, color: hd.sort && sort.key === hd.sort ? T.text : T.muted }}>{hd.label}{arrow(hd.sort)}</span>
                  ))}
                </th>
              ))}
            </tr>
                    </thead>
          {visibleGroups.map(g => {
            const expanded = isOpen(g.name)
            const ctx = { group: g.name, total: totals.present, color: paletteAt(Math.max(groupNames.indexOf(g.name), 0) + (groupNames.includes(g.name) ? 0 : groups.findIndex(x => x.name === g.name) + groupNames.length)) }
            return (
              <tbody key={g.name}>
                <tr onClick={() => toggle(g.name)} style={{ cursor: 'pointer', background: T.surface2 }}>
                  {cols.map(c => <td key={c.key} style={{ ...td, ...c.groupStyle }}>{c.groupCell?.(g, { ...ctx, expanded })}</td>)}
                </tr>
                {expanded && g.rows.map(h => (
                  <tr key={h.id} onClick={() => setEditing(h)} style={{ borderTop: `1px solid ${T.hairline}`, cursor: 'pointer' }}
                    onMouseEnter={e => (e.currentTarget.style.background = 'var(--ov-2)')} onMouseLeave={e => (e.currentTarget.style.background = '')}>
                    {cols.map(c => !c.locked && hiddenIn(c.key, g.name)
                      ? <td key={c.key} style={td} />
                      : <td key={c.key} style={{ ...td, ...c.cellStyle?.(h) }} title={c.cellTip?.(h, ctx)}>{c.cell(h, ctx)}</td>)}
                  </tr>
                ))}
              </tbody>
            )
          })}
          {visibleGroups.length === 0 && <tbody><tr><td colSpan={cols.length} style={{ ...td, textAlign: 'center', color: T.muted }}>No holdings found</td></tr></tbody>}
        </table>
      </div>
      </div>

      <aside style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
        <HoldingsSide holdings={holdings} total={totals.present} notes={notes} />
      </aside>
      </div>
      )}

      {editing && (
        <HoldingDialog holding={editing === 'new' ? null : editing} groups={groupNames} allTags={allTags}
          onClose={() => setEditing(null)}
          onDelete={editing === 'new' ? undefined : () => { setDeleting(editing); setEditing(null) }}
          onSave={input => {
            const id = editing === 'new' ? null : editing.id
            setEditing(null)
            run(id === null ? createHolding(input) : updateHolding(id, input))
          }} />
      )}
      {deleting && (
        <Modal title="Delete holding?" onClose={() => setDeleting(null)}>
          <p style={{ fontSize: F.sm, color: T.muted, marginBottom: 16 }}>
            Remove <b style={{ color: T.text }}>{displayName(deleting).name}</b> ({fmtFull(deleting.present)}) from your portfolio? This cannot be undone.
          </p>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button style={btn()} onClick={() => setDeleting(null)}>Cancel</button>
            <button style={{ ...btn(), background: T.danger, borderColor: T.danger, color: '#fff' }}
              onClick={() => { const id = deleting.id; setDeleting(null); run(deleteHolding(id)) }}>Delete</button>
          </div>
        </Modal>
      )}
    </div>
  )
}
