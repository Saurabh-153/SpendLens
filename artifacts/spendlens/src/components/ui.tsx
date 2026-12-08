import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { F, T } from '../theme'
import { IconClose } from './icons'

// Hover, pressed and keyboard-focus states for buttons and fields come from index.css (inline styles cannot express them).
export const card: CSSProperties = { background: T.surface, borderRadius: 'var(--radius, 10px)', boxShadow: 'inset 0 1px 0 var(--ov-4), 0 1px 2px rgba(0,0,0,0.25)' }
export const label: CSSProperties = { fontSize: F.xs, fontWeight: 600, letterSpacing: 0.6, textTransform: 'uppercase', color: T.muted }
export const input: CSSProperties = {
  background: T.surface2, border: `1px solid ${T.border}`, borderRadius: 6, color: T.text,
  padding: '8px 10px', fontSize: F.sm, fontFamily: 'inherit', width: '100%',
}
export const btn = (primary = false): CSSProperties => ({
  background: primary ? T.accent : T.surface2, color: primary ? '#fff' : T.text,
  border: `1px solid ${primary ? T.accent : T.border}`, borderRadius: 6, padding: '8px 14px',
  fontSize: F.sm, fontWeight: 600, cursor: 'pointer',
})

/** Digits of equal width, so figures line up and do not jump. */
export const tabular = { fontVariantNumeric: 'tabular-nums' } as const
/** Column heads of the small tables inside cards. */
export const capsHead = { color: T.muted, fontSize: F.xs, textTransform: 'uppercase', letterSpacing: 0.6 } as const
/** Cells of the wide, scrolling tables (Ledger, MF Analysis): sticky heads, right-aligned figures. */
export const th: CSSProperties = { ...label, fontSize: F.xs, padding: '8px 10px', textAlign: 'right', fontWeight: 600, whiteSpace: 'nowrap', position: 'sticky', top: 0, background: T.surface }
export const td: CSSProperties = { padding: '6px 10px', fontSize: F.sm, textAlign: 'right', whiteSpace: 'nowrap' }

/** The small coloured square before a name in a table or legend. */
export const swatch = (c: string) => <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, background: c, marginRight: 7 }} />

/** A card's heading with an optional note on the right; `caps` sets the note in capitals like the heading. */
export const cardTitle = (text: string, note?: string, { caps = false, gap = 14 }: { caps?: boolean; gap?: number } = {}) => (
  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: caps ? undefined : 'baseline', marginBottom: gap }}>
    <span style={{ ...label, fontSize: F.sm, letterSpacing: 0.8 }}>{text}</span>
    {note && <span style={{ ...label, textTransform: caps ? 'uppercase' : 'none' }}>{note}</span>}
  </div>
)

interface Option<V extends string> { id: V; label: string }

/** A row of joined buttons to pick one of a few options. */
export function Seg<V extends string>({ value, options, onChange }: { value: V; options: Option<V>[]; onChange: (v: V) => void }) {
  return (
    <div style={{ display: 'inline-flex', border: `1px solid ${T.hairline}`, borderRadius: 8, overflow: 'hidden', flexWrap: 'wrap' }}>
      {options.map(o => (
        <button key={o.id} onClick={() => onChange(o.id)} style={{
          padding: '5px 11px', fontSize: F.sm, border: 'none', cursor: 'pointer',
          background: value === o.id ? T.accent : 'transparent', color: value === o.id ? '#fff' : T.muted, fontWeight: value === o.id ? 600 : 400,
        }}>{o.label}</button>
      ))}
    </div>
  )
}

/** Underlined tabs inside a page. `badge` is drawn after a tab's name. */
export function Tabs<V extends string>({ value, tabs, onChange, badge }: { value: V; tabs: Option<V>[]; onChange: (v: V) => void; badge?: (id: V) => ReactNode }) {
  return (
    <div role="tablist" style={{ display: 'flex', gap: 4, borderBottom: `1px solid ${T.border}`, overflowX: 'auto' }}>
      {tabs.map(t => (
        <button key={t.id} role="tab" aria-selected={value === t.id} onClick={() => onChange(t.id)} style={{
          border: 'none', background: 'transparent', padding: '10px 16px', fontSize: F.md, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap', marginBottom: -1,
          color: value === t.id ? T.text : T.muted, borderBottom: `2px solid ${value === t.id ? T.accent : 'transparent'}`,
        }}>{t.label}{badge?.(t.id)}</button>
      ))}
    </div>
  )
}

/** Compact buttons for list rows in Admin tools. */
export const smallBtn: CSSProperties = { ...btn(), padding: '4px 10px', fontSize: F.sm }
export const dangerBtn: CSSProperties = { ...smallBtn, color: 'var(--danger)', borderColor: T.dangerBorder }

/** Page title, optional primary action on the right and a one-line hint: the same on every Admin tool. */
export function AdminHeader({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div style={{ marginBottom: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 34 }}>
        <h2 style={{ fontSize: F.lg, fontWeight: 700 }}>{title}</h2>
        {action}
      </div>
      {hint && <p style={{ color: T.muted, fontSize: F.sm, marginTop: 4, maxWidth: 720, lineHeight: 1.5 }}>{hint}</p>}
      <div style={{ height: 2, width: 44, marginTop: 12, borderRadius: 1, background: `linear-gradient(90deg, ${T.accent}, ${T.accent2})` }} />
    </div>
  )
}

export function Card({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return <div style={{ ...card, padding: 18, ...style }}>{children}</div>
}

const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex]:not([tabindex="-1"])'
const openModals: object[] = []   // the last one is on top: only it answers Escape and Tab

/** A dialog. Escape and the × close it. A click outside closes it only while nothing has been typed, so a slip of the
 *  mouse cannot throw away a half-filled form (`guard={false}` for dialogs with nothing to lose, such as a search).
 *  Tab stays inside it, and focus returns to where it was on close. */
export function Modal({ title, onClose, children, width = 440, guard = true }: { title: string; onClose: () => void; children: ReactNode; width?: number; guard?: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const dirty = useRef(false)
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    const el = box.current!, me = {}, before = document.activeElement as HTMLElement | null
    openModals.push(me)
    // autoFocus has already run; otherwise start on the first field (not the × button)
    if (!el.contains(document.activeElement)) (el.querySelector<HTMLElement>('input, select, textarea, button:not([data-modal-close])') ?? el).focus()
    const onKey = (e: KeyboardEvent) => {
      if (openModals[openModals.length - 1] !== me) return
      if (e.key === 'Escape') { e.stopPropagation(); close.current(); return }
      if (e.key !== 'Tab') return
      const items = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(x => x.offsetParent !== null)
      if (!items.length) { e.preventDefault(); return }
      const first = items[0], last = items[items.length - 1], at = document.activeElement
      if (!el.contains(at)) { e.preventDefault(); first.focus() }
      else if (e.shiftKey && at === first) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && at === last) { e.preventDefault(); first.focus() }
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      openModals.splice(openModals.indexOf(me), 1)
      if (before?.isConnected) before.focus()
    }
  }, [])
  const outside = (e: React.MouseEvent) => {
    if (e.target !== e.currentTarget) return
    if (!guard || !dirty.current) { onClose(); return }
    const el = box.current!   // unsaved input: stay open and nudge, so it is clear the click was seen
    el.classList.remove('modal-nudge'); void el.offsetWidth; el.classList.add('modal-nudge')
  }
  const touched = () => { dirty.current = true }
  return (
    <div onMouseDown={outside} className="modal-backdrop" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100, padding: 12 }}>
      <div ref={box} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} onInputCapture={touched} onChangeCapture={touched} className="modal-box"
        style={{ ...card, padding: 22, width, maxWidth: '100%', maxHeight: '92vh', overflowY: 'auto', outline: 'none', boxShadow: '0 20px 60px rgba(0,0,0,.45)' }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, marginBottom: 16 }}>
          <div style={{ fontSize: F.lg, fontWeight: 700, lineHeight: 1.3 }}>{title}</div>
          <button type="button" data-modal-close aria-label="Close" onClick={onClose}
            style={{ border: 'none', background: 'transparent', color: T.muted, cursor: 'pointer', padding: 4, margin: '-2px -4px 0 0', borderRadius: 6, display: 'inline-flex' }}>
            <IconClose size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

export function Field({ name, children }: { name: string; children: ReactNode }) {
  return (
    <label style={{ display: 'block', marginBottom: 12 }}>
      <div style={{ ...label, marginBottom: 5 }}>{name}</div>
      {children}
    </label>
  )
}

/** A grey block that shimmers where content will be. */
export function Skeleton({ w = '100%', h = 14, style }: { w?: number | string; h?: number | string; style?: CSSProperties }) {
  return <div className="sk" aria-hidden="true" style={{ width: w, height: h, ...style }} />
}

/** What a page or panel shows until its data arrives: the error if the request failed, otherwise a skeleton in the
 *  shape of what is coming, so the page does not jump when it does.
 *  `page` is a whole page (title, KPI tiles, table); `panel` the same without the page padding; `lines` a few rows. */
export function LoadState({ error, kind = 'page' }: { error?: string | null; kind?: 'page' | 'panel' | 'lines' }) {
  if (error) return <div role="alert" style={{ padding: kind === 'page' ? 20 : 0, color: T.negative, fontSize: F.sm }}>{error}</div>
  if (kind === 'lines') {
    return (
      <div role="status" aria-label="Loading" style={{ display: 'grid', gap: 10, padding: '4px 0' }}>
        <Skeleton w="62%" /><Skeleton w="88%" /><Skeleton w="74%" />
      </div>
    )
  }
  return (
    <div role="status" aria-label="Loading" style={{ padding: kind === 'page' ? 20 : 0, display: 'flex', flexDirection: 'column', gap: 14 }}>
      {kind === 'page' && <Skeleton w={180} h={24} />}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
        {[0, 1, 2, 3].map(i => (
          <div key={i} style={{ ...card, padding: '14px 16px', display: 'grid', gap: 10 }}>
            <Skeleton w="45%" h={11} /><Skeleton w="70%" h={24} /><Skeleton w="55%" h={11} />
          </div>
        ))}
      </div>
      <div style={{ ...card, padding: 18, display: 'grid', gap: 14 }}>
        {[92, 78, 85, 64, 80, 70].map((w, i) => <Skeleton key={i} w={`${w}%`} />)}
      </div>
    </div>
  )
}
