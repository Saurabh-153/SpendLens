import { useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  getCardsOverview, getDashboard, getPortfolioKpis, getReminderCalendar, getReminderCategories,
  type CardsOverview, type DashboardData, type PortfolioKpis, type ReminderCalendar, type ReminderCategory,
} from '../api'
import { useAuth } from '../auth'
import { inDays as when, pad, weekdayDate as dayText } from '../dates'
import { currentMonth, monthLabel, shiftMonth } from '../months'
import { navigate } from '../nav'
import { F, T, fmt, fmtFull, pnlColor, signed } from '../theme'
import { IconPlus } from './icons'
import { Meter, Spark, tileBox, tileValue } from './KpiSection'
import { btn, card, label, Skeleton, tabular } from './ui'

const DAY = 864e5
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

interface Due { date: string; name: string; kind: string; color: string; amount: number; estimated: boolean; overdue: boolean }

/** Whole days from today to an ISO date (negative when it has passed). */
const daysTo = (date: string, today: string) => Math.round((new Date(`${date}T00:00:00`).getTime() - new Date(`${today}T00:00:00`).getTime()) / DAY)

/** The landing page: one screen that ties the modules together. Each block appears only for a module the person has,
 *  and links to the page that owns the number, so nothing here is computed differently from there. */
export default function Overview() {
  const { me, can } = useAuth()
  const month = currentMonth()
  const today = iso(new Date())
  const [dash, setDash] = useState<DashboardData | null>(null)
  const [cals, setCals] = useState<ReminderCalendar[] | null>(null)
  const [cats, setCats] = useState<ReminderCategory[]>([])
  const [kpis, setKpis] = useState<PortfolioKpis | null>(null)
  const [cards, setCards] = useState<CardsOverview | null>(null)
  const [errors, setErrors] = useState<string[]>([])
  const hasExpense = can('expense'), hasHoldings = can('holdings'), hasCards = can('cards')

  useEffect(() => {
    const fail = (what: string) => (e: Error) => setErrors(x => [...x, `${what}: ${e.message}`])
    if (hasExpense) {
      getDashboard(month).then(setDash).catch(fail('Spending'))
      Promise.all([getReminderCalendar(month), getReminderCalendar(shiftMonth(month, 1))]).then(setCals).catch(fail('Reminders'))
      getReminderCategories().then(setCats).catch(() => {})
    }
    if (hasHoldings) getPortfolioKpis().then(setKpis).catch(fail('Portfolio'))
    if (hasCards) getCardsOverview().then(setCards).catch(fail('Cards'))
  }, [hasExpense, hasHoldings, hasCards, month])

  // Everything that falls due in the next 30 days, plus this month's reminders that passed without a matching expense.
  // The reminder calendar already carries card bills and SIPs, so cards are read on their own only without it.
  const dues = useMemo(() => {
    const out: Due[] = []
    const inWindow = (date: string) => { const n = daysTo(date, today); return n >= 0 && n <= 30 }
    for (const cal of cals ?? []) {
      for (const o of cal.occurrences) {
        const date = `${cal.month}-${pad(o.day)}`
        const overdue = o.state === 'missing' && date < today
        if (!overdue && !((o.state === 'up' || o.state === 'unlinked') && inWindow(date))) continue
        const cat = cats.find(c => c.id === o.category_id)
        out.push({ date, name: o.name, kind: cat?.name ?? 'Reminder', color: cat?.color ?? T.muted, amount: o.amount, estimated: o.estimated, overdue })
      }
    }
    if (!hasExpense) {
      for (const p of cards?.pay ?? []) {
        if (inWindow(p.due)) out.push({ date: p.due, name: p.name, kind: 'Card bill', color: T.warn, amount: p.expected, estimated: !p.issued, overdue: false })
      }
    }
    for (const m of kpis?.fixed.maturing ?? []) {
      if (inWindow(m.date)) out.push({ date: m.date, name: m.name, kind: 'Matures', color: T.positive, amount: m.value, estimated: false, overdue: false })
    }
    return out.sort((a, b) => a.date.localeCompare(b.date))
  }, [cals, cats, cards, kpis, hasExpense, today])

  const duesReady = (!hasExpense || !!cals) && (hasExpense || !hasCards || !!cards)
  const payable = dues.filter(d => d.kind !== 'Matures' && !d.overdue)
  const payTotal = payable.reduce((t, d) => t + d.amount, 0)
  const next = payable[0]
  const overdue = dues.filter(d => d.overdue)

  const daysInMonth = new Date(Number(month.slice(0, 4)), Number(month.slice(5)), 0).getDate()
  const daysLeft = daysInMonth - new Date().getDate()
  const spent = dash?.total_spent ?? 0, cap = dash?.budget_cap ?? 0, income = dash?.income ?? 0
  const left = cap - spent
  const saved = income - spent
  const trend = useMemo(() => (kpis?.history ?? []).slice(-90).map(p => p.total), [kpis])
  const cover = kpis?.safety.cover_months ?? null
  const xirr = kpis ? (kpis.ledger.covered_pct >= 50 && kpis.ledger.xirr != null ? kpis.ledger.xirr : kpis.returns.xirr) : null
  const topCats = useMemo(() => [...(dash?.categories ?? [])].filter(c => c.spent > 0).sort((a, b) => b.spent - a.spent).slice(0, 6), [dash])
  const maxSpent = Math.max(1, ...topCats.map(c => c.spent))

  if (!hasExpense && !hasHoldings && !hasCards && !can('ledger')) {
    return (
      <div style={{ padding: 20 }}>
        <h1 style={{ fontSize: F.lg, fontWeight: 700, marginBottom: 8 }}>Overview</h1>
        <div style={{ ...card, padding: 24, maxWidth: 560, fontSize: F.md, lineHeight: 1.6, color: T.muted }}>
          No modules are enabled for your account yet. Open <b style={{ color: T.text }}>Expense</b>, <b style={{ color: T.text }}>Investments</b> or{' '}
          <b style={{ color: T.text }}>Cards</b> above to ask the admin for access.
        </div>
      </div>
    )
  }

  return (
    <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 1280, margin: '0 auto' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px 14px', flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ fontSize: F.lg, fontWeight: 700 }}>{me?.name ? `Hello, ${me.name.split(' ')[0]}` : 'Overview'}</h1>
          <div style={{ fontSize: F.sm, color: T.muted, marginTop: 2 }}>{new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</div>
        </div>
        <div style={{ flex: 1 }} />
        {hasExpense && <button style={{ ...btn(true), display: 'inline-flex', alignItems: 'center', gap: 6 }} onClick={() => navigate('expense', { add: 1 })}><IconPlus size={14} /> Add expense</button>}
      </div>
      {errors.length > 0 && <div role="alert" style={{ color: T.negative, fontSize: F.sm }}>{errors.join(' · ')}</div>}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
        {hasHoldings && (
          <Tile name="Portfolio value" ready={!!kpis} onOpen={() => navigate('holdings')} value={kpis && fmt(kpis.total)}>
            {kpis && <>
              <Spark points={trend} dot={false} label={`Portfolio value over the last ${trend.length} recorded days`} style={{ marginTop: 4 }} />
              <Sub>
                {kpis.returns.change != null
                  ? <><b style={{ color: pnlColor(kpis.returns.change), fontWeight: 600 }}>{signed(kpis.returns.change)}</b>{kpis.returns.change_pct != null && ` (${kpis.returns.change_pct.toFixed(1)}%)`} since {kpis.returns.since ? dayText(kpis.returns.since).replace(/^\w+, /, '') : 'tracking began'}</>
                  : <>Gain <b style={{ color: pnlColor(kpis.pl), fontWeight: 600 }}>{signed(kpis.pl)}</b> on {fmt(kpis.invested)} invested</>}
              </Sub>
            </>}
          </Tile>
        )}
        {hasExpense && (
          <Tile name={`Spent in ${monthLabel(month).split(' ')[0]}`} ready={!!dash} onOpen={() => navigate('expense')} value={dash && fmtFull(spent)}>
            {dash && <>
              <Meter pct={cap ? (spent / cap) * 100 : 0} color={left < 0 ? T.negative : T.accent} style={{ margin: '6px 0 2px' }} title={`${cap ? Math.round((spent / cap) * 100) : 0}% of the month's budget`} />
              <Sub>
                {cap > 0
                  ? left >= 0 ? <><b style={{ color: T.text, fontWeight: 600 }}>{fmtFull(left)}</b> left of {fmtFull(cap)} · {daysLeft} day{daysLeft === 1 ? '' : 's'} to go</>
                    : <><b style={{ color: T.negative, fontWeight: 600 }}>{fmtFull(-left)} over</b> the {fmtFull(cap)} budget</>
                  : 'No budget set for this month'}
              </Sub>
            </>}
          </Tile>
        )}
        {hasExpense && (
          <Tile name="Saved this month" ready={!!dash} onOpen={() => navigate('expense')} value={dash && <span style={{ color: income ? pnlColor(saved) : T.muted }}>{income ? `${saved < 0 ? '-' : ''}${fmtFull(saved)}` : '—'}</span>}>
            {dash && <Sub>{income ? <>{Math.round((saved / income) * 100)}% of {fmtFull(income)} income not spent</> : 'Set your income in Admin › Targets & Budget'}</Sub>}
          </Tile>
        )}
        {(hasExpense || hasCards) && (
          <Tile name="Due in 30 days" ready={duesReady} onOpen={() => navigate(hasExpense ? 'expense' : 'cards')} value={duesReady && fmtFull(payTotal)}>
            {duesReady && <Sub>
              {overdue.length > 0 && <><b style={{ color: T.warn, fontWeight: 600 }}>{overdue.length} not logged yet</b> · </>}
              {next ? <>{payable.length} payment{payable.length === 1 ? '' : 's'}; next is {next.name} {when(daysTo(next.date, today))}</> : 'Nothing is due'}
            </Sub>}
          </Tile>
        )}
        {hasHoldings && (
          <Tile name="Emergency cover" ready={!!kpis} onOpen={() => navigate('holdings')}
            value={kpis && <span style={{ color: cover == null ? T.muted : cover >= 6 ? T.positive : cover >= 3 ? T.warn : T.negative }}>{cover == null ? '—' : `${cover.toFixed(1)} months`}</span>}>
            {kpis && <Sub>{fmt(kpis.safety.emergency)} set aside against {fmt(kpis.safety.monthly_spend)} a month of spending</Sub>}
          </Tile>
        )}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 360px), 1fr))', gap: 16, alignItems: 'start' }}>
        {(hasExpense || hasCards || hasHoldings) && (
          <Panel title="Next 30 days" hint="bills, card payments, SIPs and maturities" action={hasExpense ? { label: 'Calendar', go: () => navigate('expense') } : undefined}>
            {!duesReady ? <Lines />
              : dues.length === 0 ? <Empty>Nothing falls due in the next 30 days.</Empty>
                : <div style={{ display: 'grid' }}>
                  {dues.slice(0, 12).map((d, i) => {
                    const n = daysTo(d.date, today)
                    return (
                      <div key={`${d.date}-${d.name}-${i}`} style={{ display: 'grid', gridTemplateColumns: '10px minmax(0, 1fr) auto', gap: 12, alignItems: 'center', padding: '9px 0', borderTop: i ? `1px solid ${T.hairline}` : 'none' }}>
                        <span style={{ width: 9, height: 9, borderRadius: '50%', background: d.overdue ? T.warn : d.color }} />
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: F.md, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.name}</div>
                          <div style={{ fontSize: F.sm, color: d.overdue ? T.warn : T.muted }}>
                            {d.kind} · {dayText(d.date)} · {d.overdue ? `no expense logged, ${when(n)}` : when(n)}
                          </div>
                        </div>
                        <div style={{ fontSize: F.md, fontWeight: 600, textAlign: 'right', color: d.kind === 'Matures' ? T.positive : T.text, ...tabular }}
                          title={d.estimated ? 'An estimate: the bill has not been issued yet' : undefined}>
                          {d.amount ? `${d.kind === 'Matures' ? '+' : ''}${d.estimated ? '~' : ''}${fmtFull(d.amount)}` : '—'}
                        </div>
                      </div>
                    )
                  })}
                  {dues.length > 12 && <div style={{ fontSize: F.sm, color: T.muted, paddingTop: 8 }}>and {dues.length - 12} more</div>}
                </div>}
          </Panel>
        )}

        {hasExpense && (
          <Panel title={`Where ${monthLabel(month).split(' ')[0]} went`} hint="spend against each category's target" action={{ label: 'Expense sheet', go: () => navigate('expense') }}>
            {!dash ? <Lines />
              : topCats.length === 0 ? <Empty>No expenses logged this month yet.</Empty>
                : <div style={{ display: 'grid', gap: 12 }}>
                  {topCats.map(c => {
                    const target = (c.target_pct / 100) * income
                    const over = target > 0 && c.spent > target
                    return (
                      <div key={c.id}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: F.sm, marginBottom: 5 }}>
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.icon} {c.name}</span>
                          <span style={{ whiteSpace: 'nowrap', ...tabular }}>
                            <b style={{ fontWeight: 600, color: over ? T.negative : T.text }}>{fmtFull(c.spent)}</b>
                            {target > 0 && <span style={{ color: T.muted }}> of {fmtFull(target)}</span>}
                          </span>
                        </div>
                        <div style={{ height: 6, borderRadius: 3, background: T.surface2, overflow: 'hidden' }}>
                          <div style={{ width: `${Math.min(100, target > 0 ? (c.spent / target) * 100 : (c.spent / maxSpent) * 100)}%`, height: '100%', borderRadius: 3, background: over ? T.negative : c.color }} />
                        </div>
                      </div>
                    )
                  })}
                </div>}
          </Panel>
        )}

        {hasHoldings && (
          <Panel title="Investments" hint="from the Holdings page" action={{ label: 'Holdings', go: () => navigate('holdings') }}>
            {!kpis ? <Lines /> : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '14px 16px' }}>
                <Fact name="Invested" value={fmt(kpis.invested)} />
                <Fact name="Gain" value={signed(kpis.pl)} color={pnlColor(kpis.pl)} sub={`${kpis.pl_pct.toFixed(1)}%`} />
                <Fact name="XIRR" value={xirr == null ? '—' : `${xirr.toFixed(1)}%`} sub="a year, on your money" />
                <Fact name="SIPs" value={fmt(kpis.sip.monthly)} sub="a month" />
                {kpis.concentration.top && <Fact name="Largest holding" value={`${kpis.concentration.top.pct.toFixed(0)}%`} sub={kpis.concentration.top.name} />}
                {kpis.fixed.maturing.length > 0 && <Fact name="Next maturity" value={dayText(kpis.fixed.maturing[0].date).replace(/^\w+, /, '')} sub={kpis.fixed.maturing[0].name} />}
              </div>
            )}
          </Panel>
        )}

        {hasCards && (
          <Panel title="Cards" hint="bills expected next" action={{ label: 'Cards', go: () => navigate('cards') }}>
            {!cards ? <Lines />
              : cards.pay.length === 0 ? <Empty>No card bills on the way. Import statements on the Cards page to see them here.</Empty>
                : <div style={{ display: 'grid' }}>
                  {cards.pay.slice(0, 5).map((p, i) => (
                    <button key={p.card_id} type="button" className="row-hover plain" onClick={() => navigate('cards', { card: p.card_id })}
                      style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: 12, alignItems: 'center', padding: '9px 6px', margin: '0 -6px', border: 'none', borderTop: i ? `1px solid ${T.hairline}` : 'none', background: 'transparent', color: T.text, textAlign: 'left', cursor: 'pointer', font: 'inherit' }}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: F.md, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</div>
                        <div style={{ fontSize: F.sm, color: p.days_to_pay <= 3 ? T.warn : T.muted }}>pay by {dayText(p.pay_on)} · {when(p.days_to_pay)}{p.stale ? ' · statements are out of date' : ''}</div>
                      </div>
                      <div style={{ fontSize: F.md, fontWeight: 600, ...tabular }} title={p.issued ? undefined : 'An estimate: the bill has not been issued yet'}>{p.expected ? `${p.issued ? '' : '~'}${fmtFull(p.expected)}` : '—'}</div>
                    </button>
                  ))}
                </div>}
          </Panel>
        )}
      </div>
    </div>
  )
}

function Tile({ name, value, ready, onOpen, children }: { name: string; value: ReactNode; ready: boolean; onOpen: () => void; children?: ReactNode }) {
  return (
    <button type="button" className="plain row-hover" onClick={onOpen} title={`Open ${name.toLowerCase()}`}
      style={{ ...tileBox, border: 'none', textAlign: 'left', cursor: 'pointer', color: T.text, font: 'inherit' }}>
      <div style={label}>{name}</div>
      {ready
        ? <div style={tileValue}>{value}</div>
        : <><Skeleton w="60%" h={26} style={{ margin: '2px 0' }} /><Skeleton w="85%" h={11} style={{ marginTop: 8 }} /></>}
      {children}
    </button>
  )
}

const Sub = ({ children }: { children: ReactNode }) => <div style={{ fontSize: F.sm, color: T.muted, lineHeight: 1.45, marginTop: 2 }}>{children}</div>
const Empty = ({ children }: { children: ReactNode }) => <div style={{ fontSize: F.sm, color: T.muted, padding: '6px 0' }}>{children}</div>
const Lines = () => <div style={{ display: 'grid', gap: 12, padding: '4px 0' }}><Skeleton w="70%" /><Skeleton w="92%" /><Skeleton w="80%" /><Skeleton w="64%" /></div>

function Panel({ title, hint, action, children }: { title: string; hint?: string; action?: { label: string; go: () => void }; children: ReactNode }) {
  return (
    <section style={{ ...card, padding: 18, minWidth: 0 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, marginBottom: 12 }}>
        <h2 style={{ ...label, fontSize: F.sm, letterSpacing: 0.8, color: T.text }}>
          {title}{hint && <span style={{ textTransform: 'none', letterSpacing: 0, fontWeight: 500, marginLeft: 8, color: T.muted }}>{hint}</span>}
        </h2>
        {action && <button type="button" onClick={action.go} style={{ border: 'none', background: 'none', cursor: 'pointer', color: T.accent, fontSize: F.sm, fontWeight: 600, padding: 0, whiteSpace: 'nowrap' }}>{action.label} →</button>}
      </div>
      {children}
    </section>
  )
}

function Fact({ name, value, sub, color }: { name: string; value: string; sub?: string; color?: string }) {
  return (
    <div style={{ minWidth: 0 }}>
      <div style={label}>{name}</div>
      <div style={{ fontSize: F.lg, fontWeight: 700, marginTop: 3, color: color ?? T.text, ...tabular }}>{value}</div>
      {sub && <div style={{ fontSize: F.sm, color: T.muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{sub}</div>}
    </div>
  )
}
