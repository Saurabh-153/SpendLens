import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { addExpense, deleteExpense, expensesCsvUrl, getGrid, setCellEntries, setRange, type EntryInput, type ExpenseHit, type GridCategory, type GridEntry, type MonthlyGrid } from '../api'
import { pad } from '../dates'
import { currentMonth, shiftMonth } from '../months'
import { param, setParams } from '../nav'
import { F, MONTHS, T, fmt, fmtFull } from '../theme'
import { useNarrow } from '../useNarrow'
import { AddDialog, CellEditor } from './ExpenseDialogs'
import ExpenseSearch from './ExpenseSearch'
import { toast } from './feedback'
import { IconDownload, IconPlus, IconSearch } from './icons'
import MonthBar, { type ExpenseView } from './MonthBar'
import ReminderCalendar from './ReminderCalendar'
import { SpendingInsights, SpendingKpis, useSpending } from './SpendingInsights'
import { btn, card, input, label, LoadState } from './ui'

const DEFAULTS_KEY = 'spendlens.addDefaults'
const CAT_W_KEY = 'spendlens.categoryColumnWidth'
const CAT_W_DEFAULT = 210, CAT_W_MIN = 150, CAT_W_MAX = 420
const DAY_W = 46, DAY_W_EMPTY = 34   // the least a date column needs: with spend, and with none that month

function readDefaults(): { cat?: number; sub?: number | null } {
  try { return JSON.parse(localStorage.getItem(DEFAULTS_KEY) ?? '{}') } catch { return {} }
}
function saveDefaults(cat: number, sub: number | null) {
  try { localStorage.setItem(DEFAULTS_KEY, JSON.stringify({ cat, sub })) } catch { /* storage unavailable */ }
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const weekday = (month: string, d: number) => WEEKDAYS[new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1, d).getDay()]
const shortDate = (month: string, d: number) => `${d} ${MONTHS[Number(month.slice(5, 7)) - 1].slice(0, 3)}`
const lastDayOf = (month: string) => new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate()
const todayIn = (month: string) => (month === currentMonth() ? new Date().getDate() : 0)

function daysLeft(month: string, days: number): number {
  const now = new Date()
  const cur = `${now.getFullYear()}-${pad(now.getMonth() + 1)}`
  if (month === cur) return days - now.getDate()
  return month < cur ? 0 : days
}

// subId: undefined = the category's own row; a number/null = one of its sub-category rows (null = Unassigned)
interface Cell { catId: number; day: number; subId?: number | null }
interface SubRowData { id: number | null; name: string; total: number; perDay: number[] }

const toLine = (e: GridEntry): EntryInput => ({ id: e.id, subcategory_id: e.subcategory_id, amount: e.amount, note: e.note })
/** A day's entries that belong to other sub-categories than `subId`, as lines to send back unchanged. */
const othersOf = (entries: GridEntry[], subId: number | null) => entries.filter(e => e.subcategory_id !== subId).map(toLine)
const sumOf = (lines: { amount: number }[]) => lines.reduce((t, l) => t + l.amount, 0)

type ExpenseNav = (page: 'admin', tool: string, tab?: string) => void

function ExpenseSheet({ onNavigate, month, setMonth, bar }: {
  onNavigate: ExpenseNav; month: string; setMonth: Dispatch<SetStateAction<string>>; bar: (right: ReactNode) => ReactNode
}) {
  const [grid, setGrid] = useState<MonthlyGrid | null>(null)
  const [error, setError] = useState('')
  const [sel, setSel] = useState<Cell | null>(null)
  const [quick, setQuick] = useState<(Cell & { text: string }) | null>(null)
  const [editing, setEditing] = useState<Cell | null>(null)
  const [expanded, setExpanded] = useState<Set<number>>(new Set())
  const [adding, setAdding] = useState(() => !!param('add'))   // ?add=1: the Overview page's "Add expense" lands here
  const [searching, setSearching] = useState(false)
  const [focusDay, setFocusDay] = useState<number | null>(null)   // a day picked in Daily rhythm or from a search result
  const [phoneDay, setPhoneDay] = useState(() => todayIn(month) || 1)   // the day the phone view shows
  const narrow = useNarrow(700)   // phones get a day-by-day list instead of the 31-column grid

  const load = useCallback(() => getGrid(month).then(g => { setGrid(g); setError('') }).catch(e => setError(e.message)), [month])
  useEffect(() => { load() }, [load])
  useEffect(() => { setFocusDay(null); setSel(null); setPhoneDay(todayIn(month) || 1) }, [month])
  useEffect(() => { if (param('add')) setParams({ add: null }, 'replace') }, [])
  const spending = useSpending(month, grid)   // the KPIs and insights, reloaded with the sheet

  const gridRef = useRef(grid)
  gridRef.current = grid
  /** Run a write, reload the sheet, then `done`. A failure is shown on the bar and as a toast. */
  const run = useCallback((p: Promise<unknown>, done?: () => void) =>
    p.then(load).then(done).catch((e: Error) => { setError(e.message); toast(e.message, { error: true }) }), [load])

  const cats: GridCategory[] = useMemo(() => grid?.categories ?? [], [grid])

  /** Replace one category/day cell, and offer to undo it: the toast puts back exactly what the cell held before. */
  const writeCell = useCallback((catId: number, day: number, lines: EntryInput[]) => {
    const cat = cats.find(c => c.id === catId)
    if (!cat) return
    const date = `${month}-${pad(day)}`
    const before = (cat.days[day]?.entries ?? []).map(toLine)
    const was = sumOf(before), now = sumOf(lines.filter(l => l.amount))
    const what = now === 0 ? `Cleared ${fmtFull(was)} · ${cat.name}, ${shortDate(month, day)}` : `${cat.name}, ${shortDate(month, day)}: ${fmtFull(now)}`
    run(setCellEntries(catId, date, lines), () => toast(what, {
      undo: () => {
        // rows that still exist are restored in place; rows the change removed are added again
        const alive = new Set((gridRef.current?.month === month ? gridRef.current.categories.find(c => c.id === catId)?.days[day]?.entries ?? [] : []).map(e => e.id))
        return run(setCellEntries(catId, date, before.map(l => ({ ...l, id: l.id != null && alive.has(l.id) ? l.id : null }))))
      },
    }))
  }, [cats, month, run])

  // The Category column can be dragged wider or narrower (double-click resets it). Whatever it gives up or takes is
  // shared equally by the date columns, so the grid always fills its box. The width is remembered in this browser.
  const [catW, setCatW] = useState(() => {
    try { const v = Number(localStorage.getItem(CAT_W_KEY)); return v >= CAT_W_MIN && v <= CAT_W_MAX ? v : CAT_W_DEFAULT } catch { return CAT_W_DEFAULT }
  })
  const [boxW, setBoxW] = useState(0)
  const boxRef = useRef<HTMLDivElement | null>(null)
  const openedAt = useRef('')   // the month the sheet last scrolled to today for
  useEffect(() => {
    const el = boxRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setBoxW(el.clientWidth))
    ro.observe(el)
    setBoxW(el.clientWidth)
    return () => ro.disconnect()
  }, [grid, narrow])
  /** Bring a date column to the middle of the grid. */
  const scrollToDay = useCallback((day: number, smooth: boolean) => {
    const box = boxRef.current, th = box?.querySelector<HTMLElement>(`th[data-day="${day}"]`)
    if (!box || !th) return
    box.scrollTo({ left: Math.max(0, th.offsetLeft - box.clientWidth / 2), behavior: smooth ? 'smooth' : 'auto' })
    if (smooth) box.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [])
  useEffect(() => {
    if (!grid || grid.month !== month || !boxW || openedAt.current === month) return
    openedAt.current = month
    if (month === currentMonth() && !jump.current) scrollToDay(new Date().getDate(), false)
  }, [grid, month, boxW, scrollToDay])
  useEffect(() => { try { localStorage.setItem(CAT_W_KEY, String(catW)) } catch { /* private window */ } }, [catW])

  // A search result opens its day: the month changes if it must, and once that month's sheet is in, the day is
  // highlighted, the cell selected and the column scrolled into view.
  const jump = useRef<{ month: string; day: number; catId: number } | null>(null)
  const showDay = useCallback((day: number, catId?: number) => {
    setFocusDay(day)
    setPhoneDay(day)
    if (catId != null) setSel({ catId, day })
    requestAnimationFrame(() => scrollToDay(day, true))
  }, [scrollToDay])
  useEffect(() => {
    const j = jump.current
    if (!grid || !j || grid.month !== j.month || month !== j.month) return
    jump.current = null
    showDay(j.day, j.catId)
  }, [grid, month, showDay])
  const openHit = (h: ExpenseHit) => {
    setSearching(false)
    const m = h.date.slice(0, 7), day = Number(h.date.slice(8, 10))
    if (m === month && grid?.month === m) showDay(day, h.category_id)
    else { jump.current = { month: m, day, catId: h.category_id }; setMonth(m) }
  }

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault()
    const x0 = e.clientX, w0 = catW
    const move = (ev: MouseEvent) => setCatW(Math.min(CAT_W_MAX, Math.max(CAT_W_MIN, w0 + ev.clientX - x0)))
    const up = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); document.body.style.cursor = '' }
    document.body.style.cursor = 'col-resize'
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }
  const dayNums = useMemo(() => Array.from({ length: grid?.days ?? 0 }, (_, i) => i + 1), [grid])
  const total = useMemo(() => cats.reduce((s, c) => s + c.total, 0), [cats])
  const dailyTotals = useMemo(
    () => dayNums.map(d => cats.reduce((s, c) => s + (c.days[d]?.amount ?? 0), 0)),
    [cats, dayNums],
  )
  // Sub-category rows are built once per category per loaded grid, not on every keystroke / arrow-key move.
  const subRowCache = useMemo(() => new Map<number, SubRowData[]>(), [grid, dayNums])  // eslint-disable-line react-hooks/exhaustive-deps

  // ---- saving a cell from the grid (quick typing, Delete key)
  const saveCell = useCallback((catId: number, day: number, amount: number, subId?: number | null) => {
    const cat = cats.find(c => c.id === catId)
    if (!cat) return
    const entries = cat.days[day]?.entries ?? []
    if (subId !== undefined) {
      const mine = entries.filter(e => e.subcategory_id === subId)
      if (mine.length > 1) { setEditing({ catId, day, subId }); return }
      const line = amount ? [{ id: mine[0]?.id ?? null, subcategory_id: subId, amount, note: mine[0]?.note ?? '' }] : []
      writeCell(catId, day, [...othersOf(entries, subId), ...line])
      return
    }
    if (entries.length > 1) { setEditing({ catId, day }); return }   // several lines: use the full editor
    if (!amount) writeCell(catId, day, [])
    else if (entries.length === 1) writeCell(catId, day, [{ id: entries[0].id, subcategory_id: entries[0].subcategory_id, amount, note: entries[0].note }])
    else writeCell(catId, day, [{ id: null, subcategory_id: null, amount, note: '' }])
  }, [cats, writeCell])

  const quickRef = useRef(quick)
  quickRef.current = quick
  const commitQuick = useCallback((q: Cell & { text: string }) => {
    if (!quickRef.current) return   // already committed (Enter followed by blur)
    quickRef.current = null
    setQuick(null)
    const value = parseFloat(q.text)
    const day = cats.find(c => c.id === q.catId)?.days[q.day]
    const existing = q.subId === undefined ? day?.amount ?? 0
      : (day?.entries ?? []).filter(e => e.subcategory_id === q.subId).reduce((t, e) => t + e.amount, 0)
    const next = Number.isFinite(value) ? value : 0
    if (next === existing) return
    saveCell(q.catId, q.day, next, q.subId)
  }, [cats, saveCell])

  // ---- keyboard: N add, / search, [ ] month, arrows move, digits type, Enter details, Delete clears, Esc deselect
  const keyState = useRef({ sel, quick, editing, adding, searching, cats, grid, month })
  keyState.current = { sel, quick, editing, adding, searching, cats, grid, month }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = keyState.current
      const t = e.target as HTMLElement
      if (['INPUT', 'SELECT', 'TEXTAREA'].includes(t.tagName) || k.editing || k.adding || k.searching || e.metaKey || e.ctrlKey || e.altKey || !k.grid) return
      if (e.key === 'n' || e.key === 'N') { e.preventDefault(); setAdding(true); return }
      if (e.key === '/') { e.preventDefault(); setSearching(true); return }
      if (e.key === '[') { setMonth(m => shiftMonth(m, -1)); setSel(null); return }
      if (e.key === ']') { setMonth(m => shiftMonth(m, 1)); setSel(null); return }
      if (e.key === 'Escape') { setSel(null); return }
      if (!k.sel) return
      const idx = k.cats.findIndex(c => c.id === k.sel!.catId)
      const move = (dc: number, dd: number) => {
        e.preventDefault()
        const c = k.cats[Math.min(k.cats.length - 1, Math.max(0, idx + dc))]
        setSel({ catId: c.id, day: Math.min(k.grid!.days, Math.max(1, k.sel!.day + dd)), ...(dc === 0 && k.sel!.subId !== undefined ? { subId: k.sel!.subId } : {}) })
      }
      if (e.key === 'ArrowLeft') move(0, -1)
      else if (e.key === 'ArrowRight') move(0, 1)
      else if (e.key === 'ArrowUp') move(-1, 0)
      else if (e.key === 'ArrowDown') move(1, 0)
      else if (e.key === 'Enter') { e.preventDefault(); setEditing(k.sel) }
      else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); saveCell(k.sel.catId, k.sel.day, 0, k.sel.subId) }
      else if (/^[0-9.\-]$/.test(e.key)) { e.preventDefault(); setQuick({ ...k.sel, text: e.key }) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [saveCell, setMonth])

  const search = searching && <ExpenseSearch onClose={() => setSearching(false)} onPick={openHit} />
  if (!grid) return <>{bar(null)}<LoadState error={error} />{search}</>

  const savings = grid.income - total
  const left = daysLeft(month, grid.days)
  const openCats = cats.filter(c => !c.archived)
  const defaults = readDefaults()
  const toggle = (id: number) => setExpanded(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const usedPct = grid.budget_cap ? Math.min(100, (total / grid.budget_cap) * 100) : 0
  const editingCat = editing ? cats.find(c => c.id === editing.catId) : undefined
  const todayDay = todayIn(month)

  /** Sub-category rows of a category: its sub-categories with spend (or still active) + Unassigned if any. */
  const subRows = (cat: GridCategory): SubRowData[] => {
    const cached = subRowCache.get(cat.id)
    if (cached) return cached
    const totals = new Map(cat.subs.map(s => [s.subcategory_id, s.total]))
    const sums = new Map<number | null, number[]>()
    for (const d of dayNums) {
      for (const e of cat.days[d]?.entries ?? []) {
        let a = sums.get(e.subcategory_id)
        if (!a) { a = dayNums.map(() => 0); sums.set(e.subcategory_id, a) }
        a[d - 1] += e.amount
      }
    }
    const list = grid.subcategories
      .filter(s => s.category_id === cat.id && (totals.has(s.id) || !s.archived))
      .map(s => ({ id: s.id as number | null, name: s.name }))
    if (totals.has(null)) list.push({ id: null, name: 'Unassigned' })
    const rows = list.map(r => ({ ...r, total: totals.get(r.id) ?? 0, perDay: sums.get(r.id) ?? dayNums.map(() => 0) }))
    subRowCache.set(cat.id, rows)
    return rows
  }

  /** One day cell, either a category's own or one of its sub-category rows (subId): select, edit-in-place, open details. */
  const gridCell = (cat: GridCategory, d: number, subId: number | null | undefined, display: React.ReactNode, style: React.CSSProperties, title?: string) => {
    const isSel = sel?.catId === cat.id && sel.day === d && sel.subId === subId
    const isQuick = quick?.catId === cat.id && quick.day === d && quick.subId === subId
    return (
      <td key={d} title={title}
        onClick={() => { if (isSel) setEditing({ catId: cat.id, day: d, subId }); else { setQuick(null); setSel({ catId: cat.id, day: d, subId }) } }}
        onDoubleClick={() => setEditing({ catId: cat.id, day: d, subId })}
        style={{ ...slim(d), ...band(d), textAlign: 'center', cursor: 'pointer', ...style, outline: isSel ? `1.5px solid ${T.accent}` : undefined, outlineOffset: -1.5 }}>
        {isQuick ? (
          <input autoFocus inputMode="decimal" value={quick!.text} onChange={e => setQuick({ ...quick!, text: e.target.value })}
            onFocus={e => e.target.setSelectionRange(e.target.value.length, e.target.value.length)}
            onBlur={() => commitQuick(quick!)}
            onKeyDown={e => {
              if (e.key === 'Enter') { e.preventDefault(); commitQuick(quick!) }
              else if (e.key === 'Escape') { setQuick(null) }
              else if (e.key === 'Tab') { e.preventDefault(); const q = quick!; commitQuick(q); setSel({ catId: q.catId, day: Math.min(grid.days, q.day + 1), subId: q.subId }) }
            }}
            style={{ ...input, width: 58, padding: '5px 4px', textAlign: 'center', borderColor: T.accent }} />
        ) : display}
      </td>
    )
  }

  // Every other day column is a shade lighter, so the eye can follow a date down the grid. It is a faint overlay
  // that sits on top of whatever the cell already shows (a category tint, the header, the totals row).
  // Today's column gets a yellow wash instead, from the header down to the daily total.
  const focusTint = `color-mix(in srgb, ${T.accent} 18%, transparent)`
  const band = (d: number): React.CSSProperties => (d === focusDay ? { backgroundImage: `linear-gradient(${focusTint}, ${focusTint})` } : d === todayDay ? { backgroundImage: 'linear-gradient(rgba(250,204,21,0.10), rgba(250,204,21,0.05))' } : d % 2 === 0 ? { backgroundImage: 'linear-gradient(var(--ov-3), var(--ov-3))' } : {})
  const slim = (d: number): React.CSSProperties => (dailyTotals[d - 1] === 0 ? { padding: '9px 2px' } : {})
  const th: React.CSSProperties = { position: 'sticky', top: 0, zIndex: 2, backgroundColor: T.surface2, padding: '10px 6px', fontSize: F.xs, fontWeight: 600, color: T.muted, textAlign: 'center' }
  // The category column and the Actual / Target columns are a shade apart from the date columns, so the grid reads as
  // three bands: what it is, when, and how it compares.
  const SIDE_BG = T.sideBg
  const END_W = 70   // width of each of the two right-hand columns (Actual, Target)
  // Column widths: each date column has the least it needs, and the rest of the box is shared out equally among them.
  const dayBase = (d: number) => (dailyTotals[d - 1] === 0 ? DAY_W_EMPTY : DAY_W)
  const baseSum = dayNums.reduce((t, d) => t + dayBase(d), 0)
  const extra = Math.max(0, boxW - catW - 2 * END_W - baseSum) / Math.max(1, dayNums.length)
  const tableW = catW + 2 * END_W + baseSum + extra * dayNums.length
  const stickyRight = (bg: string, right = 0): React.CSSProperties => ({ position: 'sticky', right, zIndex: 1, background: bg, boxShadow: `-8px 0 8px -8px var(--shadow)` })
  const small: React.CSSProperties = { fontSize: F.xs, fontWeight: 400, opacity: 0.8 }

  const toInsights = () => document.getElementById('spending-insights')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  const iconBtn: React.CSSProperties = { ...btn(), display: 'inline-flex', alignItems: 'center', gap: 6, textDecoration: 'none' }
  return (
    <>
    {bar(<>
      {error && <span role="alert" style={{ color: T.negative, fontSize: F.sm }}>{error}</span>}
      {spending && !narrow && <button type="button" onClick={toInsights} style={{ border: 'none', background: 'none', cursor: 'pointer', color: T.accent, fontSize: F.sm, fontWeight: 600, padding: '6px 8px' }}>↓ Insights</button>}
      <button type="button" style={iconBtn} title="Search every month ( / )" aria-label="Search expenses" onClick={() => setSearching(true)}><IconSearch size={14} />{!narrow && 'Search'}</button>
      <a style={iconBtn} href={expensesCsvUrl({ from: `${month}-01`, to: `${month}-${pad(lastDayOf(month))}` })} aria-label="Download this month as CSV"
        title="Download this month's expenses as a CSV. Search can export any period."><IconDownload size={14} />{!narrow && 'CSV'}</a>
      <button style={{ ...btn(true), display: 'inline-flex', alignItems: 'center', gap: 6 }} title="Shortcut: N" onClick={() => setAdding(true)}><IconPlus size={14} /> Add expense</button>
    </>)}
    <div style={{ padding: narrow ? '12px 12px 20px' : '14px 24px 20px' }}>
      {spending ? <div style={{ marginBottom: 14 }}><SpendingKpis s={spending} month={month} /></div> : (
      <div style={{ ...card, padding: '12px 18px', display: 'flex', alignItems: 'center', gap: 28, flexWrap: 'wrap', marginBottom: 14 }}>
        <div style={{ flex: '1 1 260px' }}>
          <div style={{ fontSize: F.sm }}>
            <b style={{ fontFamily: 'var(--font-display, inherit)', fontSize: F.lg }}>{fmtFull(total)}</b>
            <span style={{ color: T.muted }}> spent of {fmtFull(grid.budget_cap)}</span>
          </div>
          <div style={{ height: 4, background: T.surface2, borderRadius: 2, marginTop: 8, overflow: 'hidden' }}>
            <div style={{ height: '100%', width: `${usedPct}%`, background: total > grid.budget_cap ? T.negative : `linear-gradient(90deg, ${T.accent}, ${T.accent2})`, borderRadius: 2 }} />
          </div>
        </div>
        <Stat label="Saved" value={`${savings < 0 ? '-' : ''}${fmtFull(savings)}`} color={savings >= 0 ? T.positive : T.negative} />
        <Stat label="Days left" value={String(left)} />
        {grid.total_cashback > 0 && <Stat label="Cashback" value={fmtFull(grid.total_cashback)} color={T.positive} />}
      </div>
      )}

      {narrow ? (
        <DayList grid={grid} month={month} day={Math.min(phoneDay, grid.days)} today={todayDay} dailyTotals={dailyTotals}
          onDay={setPhoneDay} onEdit={catId => setEditing({ catId, day: Math.min(phoneDay, grid.days) })} onAdd={() => setAdding(true)} />
      ) : <>
      <div ref={boxRef} style={{ ...card, overflowX: 'auto' }}>
        <table style={{ borderCollapse: 'collapse', tableLayout: 'fixed', width: tableW, fontSize: F.sm }}>
          <colgroup>
            <col style={{ width: catW }} />
            {dayNums.map(d => <col key={d} style={{ width: dayBase(d) + extra }} />)}
            <col style={{ width: END_W }} /><col style={{ width: END_W }} />
          </colgroup>
          <thead>
            <tr>
              <th style={{ ...th, left: 0, zIndex: 3, textAlign: 'left', paddingLeft: 14 }}>
                Category
                <div onMouseDown={startResize} onDoubleClick={() => setCatW(CAT_W_DEFAULT)} title="Drag to resize · double-click to reset"
                  style={{ position: 'absolute', top: 0, right: -4, width: 9, height: '100%', cursor: 'col-resize', zIndex: 5, display: 'flex', justifyContent: 'center' }}>
                  <div style={{ width: 2, height: '100%', background: 'var(--ov-5)' }} />
                </div>
              </th>
              {dayNums.map(d => <th key={d} data-day={d} title={d === todayDay ? 'Today' : undefined} style={{ ...th, ...slim(d), ...band(d), ...(d === todayDay ? { color: T.today, boxShadow: `inset 0 -2px 0 ${T.today}` } : {}) }}>
                {d === todayDay && <div style={{ position: 'absolute', top: 1, left: '50%', transform: 'translateX(-50%)', width: 0, height: 0, borderLeft: '5px solid transparent', borderRight: '5px solid transparent', borderTop: `7px solid ${T.today}`, filter: 'drop-shadow(0 0 3px rgba(250,204,21,.7))' }} />}
                <div style={d === todayDay ? { fontWeight: 800 } : undefined}>{d}</div>
                <div style={{ fontWeight: 400, color: d === todayDay ? T.today : T.muted }}>{weekday(month, d)}</div>
              </th>)}
              <th style={{ ...th, ...stickyRight(T.surface2, END_W), top: 0, zIndex: 3 }} title="What you spent, as a % of salary (the same basis as Target), with the rupee amount below. Red when over target.">Actual</th>
              <th style={{ ...th, ...stickyRight(T.surface2), top: 0, zIndex: 3 }} title="The target, as a % of salary, with the rupee amount below">Target</th>
            </tr>
          </thead>
          <tbody>
            {cats.map(cat => {
              // Spent as a share of salary: the same basis as the Target column, so the two can be compared directly.
              const pct = grid.income ? (cat.total / grid.income) * 100 : 0
              const over = cat.target_pct > 0 && pct > cat.target_pct
              const isOpen = expanded.has(cat.id)
              const rows = isOpen ? subRows(cat) : []
              const empty = cat.total === 0
              const rowBg = over ? 'rgba(244,63,94,.07)' : undefined
              return (
                <Fragment key={cat.id}>
                  <tr style={{ borderTop: `1px solid ${T.hairline}`, background: rowBg, opacity: cat.archived ? 0.7 : empty ? 0.6 : 1 }}>
                    <td style={{ position: 'sticky', left: 0, zIndex: 1, background: SIDE_BG, padding: empty ? '6px 14px' : '9px 14px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontWeight: 500, boxShadow: `inset 3px 0 0 ${cat.color}` }}>
                      <button onClick={() => toggle(cat.id)} title={isOpen ? 'Hide sub-categories' : 'Show sub-categories'} aria-expanded={isOpen}
                        style={{ background: 'none', border: 'none', color: T.muted, cursor: 'pointer', width: 16, fontSize: F.xs, marginRight: 4 }}>
                        {isOpen ? '▼' : '▶'}
                      </button>
                      {cat.icon} <span style={{ marginLeft: 4 }}>{cat.name}</span>
                      {cat.archived && <span style={{ marginLeft: 8, fontSize: F.xs, color: T.muted, borderRadius: 4, padding: '1px 5px', background: T.surface2 }}>archived</span>}
                    </td>
                    {dayNums.map(d => {
                      const cell = cat.days[d]
                      const amt = cell?.amount ?? 0
                      const multi = (cell?.entries.length ?? 0) > 1
                      return gridCell(cat, d, undefined,
                        <>{amt ? fmt(amt) : ''}{multi && <sup style={{ color: T.muted, marginLeft: 1 }}>{cell.entries.length}</sup>}</>,
                        { padding: empty ? '6px 4px' : '9px 4px', fontWeight: 400, backgroundColor: amt ? `${cat.color}2b` : undefined },
                        cell ? cell.entries.map(e => `${grid.subcategories.find(s => s.id === e.subcategory_id)?.name ?? 'Unassigned'}: ${fmtFull(e.amount)}${e.note ? ` (${e.note})` : ''}`).join('\n') : undefined)
                    })}
                    <td style={{ ...stickyRight(SIDE_BG, END_W), textAlign: 'center', lineHeight: 1.25, color: over ? T.negative : T.text, fontWeight: 400 }}>
                      {cat.total ? `${pct.toFixed(2)}%` : <span style={{ color: T.muted, fontWeight: 400 }}>—</span>}
                      {cat.total ? <div style={small}>{fmt(cat.total)}</div> : null}
                    </td>
                    <td style={{ ...stickyRight(SIDE_BG), textAlign: 'center', color: T.muted, lineHeight: 1.25 }}>
                      {cat.target_pct.toFixed(2)}%
                      {cat.target_pct > 0 && <div style={small} title="The target in rupees: its % of this month's salary">{fmt((cat.target_pct / 100) * grid.income)}</div>}
                    </td>
                  </tr>
                  {rows.map(r => (
                    <tr key={`${cat.id}-${r.id}`} style={{ background: 'var(--ov-1)', color: T.muted, borderTop: '1px solid var(--ov-6)' }}>
                      <td style={{ position: 'sticky', left: 0, zIndex: 1, background: SIDE_BG, padding: '6px 14px 6px 48px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', boxShadow: 'inset 0 1px 0 var(--ov-6)' }}>
                        {r.name}
                      </td>
                      {r.perDay.map((v, i) => gridCell(cat, i + 1, r.id, v ? fmt(v) : '', { fontSize: F.xs }))}
                      <td style={{ ...stickyRight(SIDE_BG, END_W), boxShadow: '-8px 0 8px -8px var(--shadow), inset 0 1px 0 var(--ov-6)', textAlign: 'center', fontSize: F.xs, lineHeight: 1.25 }}>
                        {r.total ? <>{grid.income ? `${((r.total / grid.income) * 100).toFixed(2)}%` : ''}<div style={{ opacity: 0.8 }}>{fmt(r.total)}</div></> : '—'}
                      </td>
                      <td style={{ ...stickyRight(SIDE_BG), boxShadow: '-8px 0 8px -8px var(--shadow), inset 0 1px 0 var(--ov-6)' }} />
                    </tr>
                  ))}
                </Fragment>
              )
            })}
            <tr style={{ borderTop: `1px solid ${T.hairline}`, fontWeight: 400 }}>
              <td style={{ position: 'sticky', left: 0, background: T.surface2, padding: '9px 14px', fontWeight: 600 }}>Daily total</td>
              {dailyTotals.map((v, i) => <td key={i} style={{ ...slim(i + 1), ...band(i + 1), textAlign: 'center', backgroundColor: T.surface2, color: v ? T.text : T.muted }}>{v ? fmt(v) : ''}</td>)}
              <td style={{ ...stickyRight(T.surface2, END_W), textAlign: 'center', lineHeight: 1.25 }}>
                {grid.income ? `${((total / grid.income) * 100).toFixed(2)}%` : ''}<div style={small}>{fmt(total)}</div>
              </td>
              <td style={{ ...stickyRight(T.surface2), textAlign: 'center', lineHeight: 1.25, color: T.muted }}>
                {grid.categories.reduce((t, c) => t + c.target_pct, 0).toFixed(2)}%<div style={small}>{fmt((grid.categories.reduce((t, c) => t + c.target_pct, 0) / 100) * grid.income)}</div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div style={{ marginTop: 10, fontSize: F.sm, color: T.muted }}>
        Click a cell, then type an amount · Enter for details · Del clears (with undo) · ←↑↓→ move · N new expense · / search · [ ] change month
      </div>
      </>}

      {spending && <SpendingInsights s={spending} month={month} grid={grid} onReview={() => onNavigate('admin', 'subcategories', 'review')} onPickDay={day => showDay(day)} />}

      {editing && editingCat && (
        <CellEditor category={editingCat} day={editing.day} month={month} subs={grid.subcategories} subId={editing.subId}
          entries={(editingCat.days[editing.day]?.entries ?? []).filter(x => editing.subId === undefined || x.subcategory_id === editing.subId)}
          onClose={() => setEditing(null)}
          onSave={lines => {
            const e = editing
            setEditing(null)
            const others = e.subId === undefined ? [] : othersOf(editingCat.days[e.day]?.entries ?? [], e.subId)
            writeCell(e.catId, e.day, [...others, ...lines])
          }} />
      )}
      {adding && (
        <AddDialog cats={openCats} subs={grid.subcategories} days={grid.days} onClose={() => setAdding(false)}
          defaultDay={narrow ? Math.min(phoneDay, grid.days) : todayDay || 1} initialCat={defaults.cat} initialSub={defaults.sub ?? null}
          onSave={v => {
            setAdding(false)
            saveDefaults(v.cat, v.sub)
            const name = cats.find(c => c.id === v.cat)?.name ?? 'expense'
            if (v.from === v.to) {
              let made = 0
              run(addExpense(v.cat, `${month}-${pad(v.from)}`, v.amount, v.sub, v.note).then(r => { made = r.id }),
                () => { setPhoneDay(v.from); toast(`Added ${fmtFull(v.amount)} · ${name}, ${shortDate(month, v.from)}`, { undo: () => run(deleteExpense(made)) }) })
            } else {
              run(setRange(v.cat, month, v.from, v.to, v.amount, v.sub, v.replace ? 'replace' : 'add', v.note),
                () => toast(`${v.replace ? 'Set' : 'Added'} ${fmtFull(v.amount)} on ${v.to - v.from + 1} days · ${name}`))
            }
          }} />
      )}
      {search}
    </div>
    </>
  )
}

/** The phone view of a month: a strip of days, the chosen day's expenses, and the month by category. Entering and
 *  fixing a day's spend is what a phone is for, so that is one tap away; the full grid stays on wider screens. */
function DayList({ grid, month, day, today, dailyTotals, onDay, onEdit, onAdd }: {
  grid: MonthlyGrid; month: string; day: number; today: number; dailyTotals: number[]
  onDay: (d: number) => void; onEdit: (catId: number) => void; onAdd: () => void
}) {
  const strip = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = strip.current?.querySelector<HTMLElement>(`[data-day="${day}"]`)
    if (el && strip.current) strip.current.scrollTo({ left: el.offsetLeft - strip.current.clientWidth / 2 + el.clientWidth / 2 })
  }, [day, month])
  const lines = grid.categories.flatMap(cat => (cat.days[day]?.entries ?? []).map(e => ({ cat, e })))
  const subName = (id: number | null) => (id == null ? null : grid.subcategories.find(s => s.id === id)?.name ?? null)
  const withSpend = grid.categories.filter(c => c.total > 0).sort((a, b) => b.total - a.total)
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div ref={strip} className="no-scrollbar" role="tablist" aria-label="Day" style={{ ...card, display: 'flex', gap: 4, padding: 6, overflowX: 'auto', position: 'relative' }}>
        {dailyTotals.map((v, i) => {
          const d = i + 1, on = d === day
          return (
            <button key={d} type="button" role="tab" data-day={d} aria-selected={on} aria-label={`${shortDate(month, d)}${v ? `, ${fmtFull(v)}` : ''}`} onClick={() => onDay(d)} style={{
              flex: '0 0 46px', height: 58, borderRadius: 9, border: d === today && !on ? `1px solid ${T.today}` : '1px solid transparent', cursor: 'pointer',
              display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2,
              background: on ? T.accent : 'transparent', color: on ? '#fff' : T.text,
            }}>
              <span style={{ fontSize: F.xs, opacity: 0.75 }}>{weekday(month, d)}</span>
              <b style={{ fontSize: F.md, fontWeight: 700 }}>{d}</b>
              <span style={{ width: 5, height: 5, borderRadius: '50%', background: v ? (on ? '#fff' : T.accent) : 'transparent' }} />
            </button>
          )
        })}
      </div>

      <div style={{ ...card, padding: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, marginBottom: 10 }}>
          <div>
            <div style={label}>{weekday(month, day)}{day === today ? ' · today' : ''}</div>
            <div style={{ fontSize: F.lg, fontWeight: 700 }}>{shortDate(month, day)}</div>
          </div>
          <div style={{ fontFamily: 'var(--font-display, inherit)', fontSize: F.xl, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{fmtFull(dailyTotals[day - 1] ?? 0)}</div>
        </div>
        {lines.length === 0 && <div style={{ fontSize: F.sm, color: T.muted, padding: '4px 0 12px' }}>Nothing logged for this day.</div>}
        {lines.map(({ cat, e }) => (
          <button key={e.id} type="button" className="row-hover plain" onClick={() => onEdit(cat.id)} style={{
            display: 'grid', gridTemplateColumns: '4px minmax(0, 1fr) auto', gap: 12, alignItems: 'center', width: '100%', minHeight: 48, padding: '8px 6px 8px 0',
            border: 'none', borderTop: `1px solid ${T.hairline}`, background: 'transparent', color: T.text, textAlign: 'left', cursor: 'pointer', font: 'inherit',
          }}>
            <span style={{ alignSelf: 'stretch', borderRadius: 2, background: cat.color }} />
            <span style={{ minWidth: 0 }}>
              <span style={{ display: 'block', fontSize: F.md, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {cat.icon} {cat.name}{subName(e.subcategory_id) && <span style={{ color: T.muted }}> › {subName(e.subcategory_id)}</span>}
              </span>
              {e.note && <span style={{ display: 'block', fontSize: F.sm, color: T.muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{e.note}</span>}
            </span>
            <b style={{ fontSize: F.md, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{e.amount < 0 ? '-' : ''}{fmtFull(e.amount)}</b>
          </button>
        ))}
        <button type="button" onClick={onAdd} style={{ ...btn(true), width: '100%', height: 46, marginTop: 12, fontSize: F.md, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
          <IconPlus size={16} /> Add expense on {shortDate(month, day)}
        </button>
      </div>

      {withSpend.length > 0 && (
        <div style={{ ...card, padding: 14 }}>
          <div style={{ ...label, marginBottom: 6 }}>This month by category</div>
          {withSpend.map(cat => {
            const pct = grid.income ? (cat.total / grid.income) * 100 : 0
            const over = cat.target_pct > 0 && pct > cat.target_pct
            return (
              <div key={cat.id} style={{ display: 'grid', gridTemplateColumns: '4px minmax(0, 1fr) auto', gap: 12, alignItems: 'center', padding: '9px 0', borderTop: `1px solid ${T.hairline}` }}>
                <span style={{ alignSelf: 'stretch', borderRadius: 2, background: cat.color }} />
                <span style={{ minWidth: 0 }}>
                  <span style={{ display: 'block', fontSize: F.md, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{cat.icon} {cat.name}</span>
                  {cat.target_pct > 0 && <span style={{ display: 'block', fontSize: F.sm, color: over ? T.negative : T.muted }}>{pct.toFixed(1)}% of salary · target {cat.target_pct.toFixed(1)}%</span>}
                </span>
                <b style={{ fontSize: F.md, fontWeight: 600, color: over ? T.negative : T.text, fontVariantNumeric: 'tabular-nums' }}>{fmtFull(cat.total)}</b>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

function Stat({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div>
      <div style={{ fontSize: F.xs, color: T.muted, marginBottom: 2 }}>{label}</div>
      <div style={{ fontFamily: 'var(--font-display, inherit)', fontSize: F.lg, fontWeight: 600, color: color ?? T.text }}>{value}</div>
    </div>
  )
}

const VIEW_KEY = 'spendlens.expenseView'

/** Sheet | Calendar under one month bar. Only the chosen view is mounted, so the sheet's keyboard shortcuts are off while the calendar shows. */
export default function Expense({ onNavigate }: { onNavigate: ExpenseNav }) {
  const [view, setView] = useState<ExpenseView>(() => {
    if (param('add')) return 'sheet'   // "Add expense" from the Overview page opens the sheet's dialog
    try { return localStorage.getItem(VIEW_KEY) === 'calendar' ? 'calendar' : 'sheet' } catch { return 'sheet' }
  })
  const [month, setMonth] = useState(currentMonth)   // one month for the Sheet and the Calendar
  const choose = (v: ExpenseView) => {
    setView(v)
    try { localStorage.setItem(VIEW_KEY, v) } catch { /* storage unavailable */ }
  }
  const bar = (right: ReactNode) => <MonthBar month={month} onMonth={setMonth} view={view} onView={choose} right={right} />
  return view === 'sheet'
    ? <ExpenseSheet onNavigate={onNavigate} month={month} setMonth={setMonth} bar={bar} />
    : <ReminderCalendar month={month} bar={bar} />
}
