import { useState } from 'react'
import type { Holding, HoldingInput } from '../api'
import { F, HOLDING_TYPES, T, fmtFull, pnlColor, signed } from '../theme'
import { btn, Field, input, label, Modal } from './ui'

// MF / FD / PF / cash are entered as amounts (stored as qty 1 × amounts); EQ and gold as quantity × price.
const DIRECT = ['MF', 'FD', 'PF', 'CASH']
/** Where holdings without a group are listed. */
export const OTHER = 'Others'

// which of the linked value boxes in the dialog is typed
type EntryMode = 'b' | 'value' | 'profit'

/** Add or edit one holding. */
export default function HoldingDialog({ holding, groups, allTags, onClose, onSave, onDelete }: {
  holding: Holding | null; groups: string[]; allTags: string[]; onClose: () => void; onSave: (h: HoldingInput) => void; onDelete?: () => void
}) {
  const [name, setName] = useState(holding?.name ?? '')
  const [ticker, setTicker] = useState(holding?.ticker ?? '')
  const [sector, setSector] = useState(holding?.sector ?? '')
  const [grp, setGrp] = useState(holding?.grp ?? '')
  const [type, setType] = useState(holding?.asset_type ?? 'EQ')
  const [notes, setNotes] = useState(holding?.notes ?? '')
  const [tags, setTags] = useState(holding?.tags ?? '')
  const [exposure, setExposure] = useState(holding?.exposure === 'Cash' ? 'Debt' : holding?.exposure ?? '')
  const [sip, setSip] = useState(holding?.sip_amount ? String(holding.sip_amount) : '')
  const [sipDay, setSipDay] = useState(holding?.sip_day ? String(holding.sip_day) : '')
  const [maturity, setMaturity] = useState(holding?.maturity ?? '')
  const [rate, setRate] = useState(holding?.rate ? String(holding.rate) : '')
  const [startDate, setStartDate] = useState(holding?.start_date ?? '')
  const [comp, setComp] = useState(holding?.compounding || 'Q')
  const [manual, setManual] = useState(!!holding?.manual)
  const [credits, setCredits] = useState(holding?.credits ?? '')
  const [rd, setRd] = useState(!!holding?.rd)
  const [fixedOpen, setFixedOpen] = useState(false)
  const direct = DIRECT.includes(type)
  const cash = type === 'CASH'
  const [qty, setQty] = useState(String(holding?.qty ?? ''))
  // For priced types these are per-unit prices; for direct types they are invested / present totals.
  const [a, setA] = useState(String(DIRECT.includes(holding?.asset_type ?? '') ? holding?.invested ?? '' : holding?.buy_price ?? ''))
  const [b, setB] = useState(String(DIRECT.includes(holding?.asset_type ?? '') ? holding?.present ?? '' : holding?.cmp ?? ''))

  // amounts and per-unit prices mean different things: keep what was typed unless the entry style changes
  const changeType = (t: string) => {
    if (DIRECT.includes(t) !== direct) { setA(''); setB('') } else setB(bNow)
    setTyped(t === 'GOLD' && !direct ? shown.value : ''); setMode(t === 'GOLD' ? 'value' : 'b'); setType(t)
  }
  const n = (s: string) => parseFloat(s) || 0
  // What is typed: 'b' itself, gold's total present value, or the profit. `typed` is the text in the last two. Profit is
  // measured from the saved value (from invested for a new holding), and for gold always from invested = quantity × avg
  // buy price; gold's quantity never changes the present value typed, only the price per unit stored for it.
  const gold = type === 'GOLD'
  const [mode, setMode] = useState<EntryMode>(gold ? 'value' : 'b')
  const [typed, setTyped] = useState(gold && holding ? String(holding.present) : '')
  const round = (v: number, places = 2) => String(Number(v.toFixed(places)))
  const units = direct ? 1 : n(qty)
  const base = holding && !gold ? holding.present : units * n(a)
  const present = mode === 'profit' ? base + n(typed) : mode === 'value' ? n(typed) : units * n(b)
  const untouched = gold && holding?.asset_type === 'GOLD' && units === holding.qty && Math.abs(present - holding.present) < 0.005
  const price = mode === 'b' ? n(b) : untouched ? holding.cmp : units ? present / units : 0
  const bNow = mode === 'b' ? b : units ? round(price, direct ? 2 : 4) : ''
  const needsQty = mode !== 'b' && !units && present !== 0   // a total can't be turned into a price without a quantity
  const blank = mode === 'value' ? typed === '' : mode === 'b' && (b === '' || !units)
  const shown: Record<EntryMode, string> = {
    b: bNow,
    value: mode === 'value' ? typed : blank ? '' : round(present),
    profit: mode === 'profit' ? typed : blank ? '' : round(present - base),
  }
  const pickEntry = (m: EntryMode) => { if (m === 'b') setB(bNow); else setTyped(shown[m]); setMode(m) }
  const invested = cash ? present : direct ? n(a) : n(qty) * n(a)
  const canFixed = type !== 'EQ' && type !== 'GOLD'
  const showFixed = canFixed && (type === 'FD' || type === 'PF' || n(rate) > 0 || fixedOpen)
  const auto = showFixed && !manual && n(rate) > 0 && !!startDate
  const rdOn = auto && rd && n(sip) > 0
  const pnl = present - invested
  const tagList = tags.split(',').map(t => t.trim()).filter(Boolean)
  const toggleTag = (t: string) => setTags((tagList.includes(t) ? tagList.filter(x => x !== t) : [...tagList, t]).join(', '))
  const field = (name: string, value: string, set: (v: string) => void, type = 'number', autoFocus = false) => (
    <Field name={name}><input style={input} type={type} value={value} autoFocus={autoFocus} onChange={e => set(e.target.value)} /></Field>
  )
  const hint: React.CSSProperties = { fontSize: F.sm, color: T.muted, margin: '-4px 0 10px' }
  // one of the linked boxes: the radio picks which is typed, the others are calculated
  const entry = (name: string, m: EntryMode) => {
    const on = mode === m
    return (
      <div style={{ flex: 1, minWidth: 0, marginBottom: 12 }}>
        <label style={{ ...label, display: 'flex', alignItems: 'center', gap: 6, marginBottom: 5, cursor: 'pointer', color: on ? T.text : T.muted }}>
          <input type="radio" name="holding-entry" checked={on} onChange={() => pickEntry(m)} style={{ margin: 0 }} />{name}
        </label>
        <input style={{ ...input, color: on ? T.text : T.muted }} type="number" step="any" aria-label={name} value={shown[m]} readOnly={!on}
          title={on ? undefined : 'Calculated – select its radio button to type here'} autoFocus={!!holding && m !== 'profit'}
          onChange={e => (m === 'b' ? setB : setTyped)(e.target.value)} />
      </div>
    )
  }
  const entryRow = (
    <>
      <div role="radiogroup" aria-label="Value to enter" style={{ display: 'flex', gap: 10, alignItems: 'flex-end' }}>
        {entry('Present value (₹)', gold ? 'value' : 'b')}
        {entry('Profit (₹)', 'profit')}
      </div>
      <div style={hint}>
        {needsQty ? 'Enter the quantity and average buy price: they give the invested amount.'
          : <>{holding && !gold ? `Profit is the change since the saved value, ${fmtFull(base)}.` : 'Profit is the present value minus the invested amount.'} Enter a loss as a negative number.</>}
        {gold && ticker.trim() && ' If automatic pricing is on, the next refresh replaces this value.'}
      </div>
    </>
  )

  return (
    <Modal title={holding ? 'Edit holding' : 'Add holding'} onClose={onClose} width={560}>
      {field('Name', name, setName, 'text')}
      <div style={{ display: 'flex', gap: 10 }}>
        <div style={{ flex: 1 }}>
          <Field name="Type">
            <select style={input} value={type} onChange={e => changeType(e.target.value)}>
              {HOLDING_TYPES.map(t => <option key={t}>{t}</option>)}
            </select>
          </Field>
        </div>
        <div style={{ flex: 1 }}>
          <Field name="Group">
            <select style={input} value={grp} onChange={e => setGrp(e.target.value)}>
              <option value="">{OTHER}</option>
              {groups.map(g => <option key={g}>{g}</option>)}
            </select>
          </Field>
        </div>
      </div>
      {(type === 'EQ' || type === 'GOLD' || ['FD', 'PF', 'CASH'].includes(type)) && (
        <div style={{ display: 'flex', gap: 10 }}>
          {(type === 'EQ' || type === 'GOLD') && <div style={{ flex: 1 }}>{field('Ticker', ticker, setTicker, 'text')}</div>}
          {['FD', 'PF', 'CASH'].includes(type) && <div style={{ flex: 1 }}>{field('Bank / institution', sector, setSector, 'text')}</div>}
        </div>
      )}
      {cash ? (
        field('Amount (₹)', b, setB, 'number', !!holding)
      ) : direct ? (
        <>
        <div style={{ display: 'flex', gap: 10 }}>
          <div style={{ flex: 1 }}>{rdOn ? <Field name="Invested"><div style={{ ...input, color: T.muted }}>Auto (deposits)</div></Field> : field('Invested (₹)', a, setA)}</div>
          {auto && <div style={{ flex: 1 }}><Field name="Present value"><div style={{ ...input, color: T.muted }}>Auto-calculated</div></Field></div>}
        </div>
        {!auto && entryRow}
        </>
      ) : gold ? (
        <>
          <div style={{ display: 'flex', gap: 10 }}>
            <div style={{ flex: 1 }}>{field('Quantity', qty, setQty)}</div>
            <div style={{ flex: 1 }}>{field('Avg buy price (₹)', a, setA)}</div>
            <div style={{ flex: 1 }}><Field name="Invested (₹)"><input style={{ ...input, color: T.muted }} value={round(invested)} readOnly title="Quantity × average buy price" /></Field></div>
          </div>
          {entryRow}
        </>
      ) : (
        <>
          {field('Quantity', qty, setQty)}
          <div style={{ display: 'flex', gap: 10 }}>
            <div style={{ flex: 1 }}>{field('Avg buy price (₹)', a, setA)}</div>
            <div style={{ flex: 1 }}>{field('Current price (₹)', b, setB, 'number', !!holding)}</div>
          </div>
        </>
      )}
      {!cash && (
        <div style={{ display: 'flex', gap: 10 }}>
          <div style={{ flex: 1 }}>{field('Monthly SIP (₹)', sip, setSip)}</div>
          {n(sip) > 0 && <div style={{ flex: 1 }}>{field('SIP day (1-31)', sipDay, setSipDay)}</div>}
        </div>
      )}
      {showFixed ? (
        <>
          <div style={{ display: 'flex', gap: 10 }}>
            <div style={{ flex: 1 }}>{field('Interest rate (% p.a.)', rate, setRate)}</div>
            <div style={{ flex: 1 }}>
              <Field name="Compounding">
                <select style={input} value={comp} onChange={e => setComp(e.target.value)}>
                  <option value="Q">Quarterly</option><option value="A">Annual</option><option value="S">Simple</option><option value="Y">Credited yearly (cumulative FD)</option>
                </select>
              </Field>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 10 }}>
            <div style={{ flex: 1 }}>{field('Opening date', startDate, setStartDate, 'date')}</div>
            <div style={{ flex: 1 }}>{field('Closing date', maturity, setMaturity, 'date')}</div>
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: F.sm, marginBottom: 10, cursor: 'pointer' }}>
            <input type="checkbox" checked={manual} onChange={e => setManual(e.target.checked)} />
            Manual value – switch off auto-calculation and keep the present value I type
          </label>
          {comp === 'Y' && (
            <Field name="Interest credited so far (date, amount – one per line)">
              <textarea style={{ ...input, height: 70, resize: 'vertical' }} value={credits} placeholder="2024-05-31, 13759" onChange={e => setCredits(e.target.value)} />
            </Field>
          )}
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: F.sm, marginBottom: 10, cursor: 'pointer' }}>
            <input type="checkbox" checked={rd} onChange={e => setRd(e.target.checked)} />
            Recurring deposit – the monthly SIP is deposited from the opening date, each deposit earning interest from its own date
          </label>
          <div style={{ fontSize: F.sm, color: T.muted, margin: '-4px 0 12px' }}>
            {auto ? 'Present value is calculated from the invested amount, rate and dates (it stops growing at the closing date).' : 'Add a rate and opening date to calculate the present value automatically.'}
          </div>
        </>
      ) : canFixed && (
        <button type="button" style={{ ...btn(), padding: '4px 10px', fontSize: F.sm, marginBottom: 12 }} onClick={() => setFixedOpen(true)}>+ Fixed-rate return</button>
      )}
      <details open={!!(holding?.notes || holding?.tags || holding?.exposure)} style={{ marginBottom: 12 }}>
        <summary style={{ cursor: 'pointer', fontSize: F.sm, color: T.muted, marginBottom: 10 }}>Classification &amp; notes</summary>
        <Field name="Exposure">
          <select style={input} value={exposure} onChange={e => setExposure(e.target.value)}>
            <option value="">Auto</option>
            {['Equity', 'Gold', 'Debt'].map(x => <option key={x}>{x}</option>)}
          </select>
        </Field>
        <div style={hint}>What the money is really in (cash counts as Debt). Auto guesses from the type and name.</div>
        <Field name="Tags">
          <input style={input} value={tags} placeholder="e.g. Pharma" onChange={e => setTags(e.target.value)} />
        </Field>
        {allTags.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, margin: '-4px 0 10px' }}>
            {allTags.map(t => (
              <button key={t} type="button" onClick={() => toggleTag(t)} style={{
                padding: '1px 7px', borderRadius: 4, fontSize: F.xs, cursor: 'pointer', background: tagList.includes(t) ? T.accent : 'transparent',
                color: tagList.includes(t) ? '#fff' : T.muted, border: `1px solid ${tagList.includes(t) ? T.accent : T.border}`,
              }}>{t}</button>
            ))}
          </div>
        )}
        <div style={hint}>Extra labels such as sector or theme. Click an existing tag to reuse it.</div>
        {field('Notes', notes, setNotes, 'text')}
      </details>
      {!cash && (
        <div style={{ fontSize: F.sm, marginBottom: 14, color: pnlColor(pnl) }}>
          Gain: {signed(pnl, fmtFull)} ({(invested ? (pnl / invested) * 100 : 0).toFixed(2)}%)
        </div>
      )}
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
        {onDelete && <button style={{ ...btn(), color: T.danger, borderColor: T.dangerBorder, marginRight: 'auto' }} onClick={onDelete}>Delete</button>}
        <button style={btn()} onClick={onClose}>Cancel</button>
        <button style={{ ...btn(true), opacity: name.trim() && !needsQty ? 1 : 0.5 }} disabled={!name.trim() || needsQty}
          onClick={() => onSave({
            name: name.trim(), ticker: type === 'EQ' || type === 'GOLD' ? ticker.trim() : '', sector: ['FD', 'PF', 'CASH'].includes(type) ? sector.trim() : holding?.sector ?? '',
            asset_type: type, notes: notes.trim(), exposure, tags: tagList.join(', '),
            grp: grp.trim(), sip_amount: cash ? 0 : n(sip), sip_day: !cash && n(sip) > 0 ? Math.min(31, Math.max(0, Math.round(n(sipDay)))) : 0, maturity: showFixed ? maturity : '', rate: showFixed ? n(rate) : 0, start_date: showFixed ? startDate : '', compounding: comp, rd: showFixed && rd ? 1 : 0, credits: showFixed && comp === 'Y' ? credits.trim() : '', manual: showFixed && manual ? 1 : 0,
            qty: direct ? 1 : n(qty), buy_price: cash ? n(b) : n(a), cmp: direct ? n(bNow) : price,
          })}>Save</button>
      </div>
    </Modal>
  )
}
