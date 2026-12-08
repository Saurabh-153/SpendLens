// Toasts ("Saved · Undo") and the yes/no dialog, callable from anywhere: `toast('Saved')`, `await ask('Delete it?')`.
// <FeedbackHost /> is mounted once in App and draws them.
import { useEffect, useState, useSyncExternalStore } from 'react'
import { F, T } from '../theme'
import { IconClose, IconUndo } from './icons'
import { btn, Modal } from './ui'

interface ToastItem { id: number; text: string; tone: 'ok' | 'error'; undo?: () => unknown }
interface Question { message: string; detail?: string; confirm: string; danger: boolean; answer: (yes: boolean) => void }

let toasts: ToastItem[] = []
let question: Question | null = null
let seq = 0
const listeners = new Set<() => void>()
const emit = () => listeners.forEach(f => f())
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f) } }

function dismiss(id: number) {
  toasts = toasts.filter(t => t.id !== id)
  emit()
}

/** Show a short message at the bottom of the screen. With `undo`, it stays longer and offers the button. */
export function toast(text: string, opts: { undo?: () => unknown; error?: boolean } = {}) {
  const id = ++seq
  toasts = [...toasts.slice(-2), { id, text, tone: opts.error ? 'error' : 'ok', undo: opts.undo }]
  emit()
  window.setTimeout(() => dismiss(id), opts.undo ? 7000 : opts.error ? 6000 : 2600)
}

/** A yes/no question in the app's own dialog (instead of the browser's confirm box). Resolves true on yes. */
export function ask(message: string, opts: { detail?: string; confirm?: string; danger?: boolean } = {}): Promise<boolean> {
  return new Promise(resolve => {
    question?.answer(false)
    question = { message, detail: opts.detail, confirm: opts.confirm ?? 'Delete', danger: opts.danger ?? true, answer: resolve }
    emit()
  })
}

function settle(yes: boolean) {
  const q = question
  question = null
  emit()
  q?.answer(yes)
}

export default function FeedbackHost() {
  const items = useSyncExternalStore(subscribe, () => toasts)
  const q = useSyncExternalStore(subscribe, () => question)
  return (
    <>
      <div aria-live="polite" style={{ position: 'fixed', left: '50%', bottom: 22, transform: 'translateX(-50%)', zIndex: 300, display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'center', pointerEvents: 'none', width: 'max-content', maxWidth: 'calc(100vw - 24px)' }}>
        {items.map(t => <ToastView key={t.id} t={t} />)}
      </div>
      {q && (
        <Modal title={q.message} onClose={() => settle(false)} width={400}>
          {q.detail && <p style={{ fontSize: F.sm, color: T.muted, lineHeight: 1.5, marginBottom: 16 }}>{q.detail}</p>}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button style={btn()} onClick={() => settle(false)}>Cancel</button>
            <button autoFocus style={q.danger ? { ...btn(), background: T.danger, borderColor: T.danger, color: '#fff' } : btn(true)} onClick={() => settle(true)}>{q.confirm}</button>
          </div>
        </Modal>
      )}
    </>
  )
}

function ToastView({ t }: { t: ToastItem }) {
  const [busy, setBusy] = useState(false)
  const [shown, setShown] = useState(false)
  useEffect(() => { const r = requestAnimationFrame(() => setShown(true)); return () => cancelAnimationFrame(r) }, [])
  const undo = async () => {
    setBusy(true)
    try { await t.undo!() } finally { dismiss(t.id) }
  }
  return (
    <div role={t.tone === 'error' ? 'alert' : 'status'} className="toast" data-shown={shown} style={{
      pointerEvents: 'auto', display: 'flex', alignItems: 'center', gap: 12, padding: '9px 10px 9px 14px', borderRadius: 10, fontSize: F.sm, fontWeight: 500,
      background: T.surface, color: T.text, border: `1px solid ${t.tone === 'error' ? T.negative : T.border}`, boxShadow: '0 10px 30px var(--shadow)', maxWidth: '100%',
    }}>
      <span style={{ width: 8, height: 8, borderRadius: '50%', flexShrink: 0, background: t.tone === 'error' ? T.negative : T.positive }} />
      <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{t.text}</span>
      {t.undo && (
        <button type="button" disabled={busy} onClick={undo} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, border: 'none', cursor: 'pointer', borderRadius: 7, padding: '5px 10px', fontSize: F.sm, fontWeight: 700, color: T.accent, background: `color-mix(in srgb, ${T.accent} 14%, transparent)`, opacity: busy ? 0.6 : 1 }}>
          <IconUndo size={14} /> Undo
        </button>
      )}
      <button type="button" aria-label="Dismiss" onClick={() => dismiss(t.id)} style={{ border: 'none', background: 'transparent', color: T.muted, cursor: 'pointer', padding: 4, borderRadius: 6, display: 'inline-flex' }}>
        <IconClose size={14} />
      </button>
    </div>
  )
}
