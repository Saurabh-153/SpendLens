import { useCallback, useEffect, useState } from 'react'
import {
  dismissTelegramMessage, getCategories, getSubcategories, getTelegramInbox, getTelegramStatus, resolveTelegramMessage,
  type Category, type Subcategory, type TelegramMessage, type TelegramStatus,
} from '../../api'
import { dateTime as when } from '../../dates'
import { F, fmtFull, T } from '../../theme'
import { ask, toast } from '../feedback'
import { AdminHeader, btn, Card, dangerBtn, input, LoadState } from '../ui'


function Dot({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, fontSize: F.sm, padding: '3px 0' }}>
      <span style={{ width: 8, height: 8, borderRadius: 4, background: ok ? T.positive : T.muted, flexShrink: 0 }} />
      <span>{children}</span>
    </div>
  )
}

export default function Telegram() {
  const [status, setStatus] = useState<TelegramStatus | null>(null)
  const [rows, setRows] = useState<TelegramMessage[]>([])
  const [cats, setCats] = useState<Category[]>([])
  const [subs, setSubs] = useState<Subcategory[]>([])
  const [pick, setPick] = useState<Record<number, { cat: number; sub: number }>>({})
  const [error, setError] = useState('')

  const load = useCallback(() => Promise.all([getTelegramStatus(), getTelegramInbox()])
    .then(([s, r]) => { setStatus(s); setRows(r); setError('') }).catch(e => setError(e.message)), [])
  useEffect(() => {
    load()
    getCategories().then(c => setCats(c.filter(x => x.status === 'active'))).catch(() => {})
    getSubcategories().then(s => setSubs(s.filter(x => x.status === 'active'))).catch(() => {})
  }, [load])

  const add = async (m: TelegramMessage) => {
    const p = pick[m.id]
    if (!p?.cat) return
    try {
      await resolveTelegramMessage(m.id, p.cat, p.sub || null)
      toast(`Added ${fmtFull(m.amount ?? 0)} to ${cats.find(c => c.id === p.cat)?.name ?? 'the category'}`)
      await load()
    } catch (e) { toast((e as Error).message, { error: true }) }
  }

  const dismiss = async (m: TelegramMessage) => {
    if (!await ask('Dismiss this message?', { detail: `"${m.text}" will not be added as an expense.`, confirm: 'Dismiss', danger: true })) return
    try { await dismissTelegramMessage(m.id); await load() } catch (e) { toast((e as Error).message, { error: true }) }
  }

  if (!status) return <div><AdminHeader title="Telegram" /><LoadState error={error || null} kind="panel" /></div>

  return (
    <div>
      <AdminHeader title="Telegram" hint="Send an expense to your bot as “450 swiggy dinner”. Messages sent while SpendLens is off are added when it next starts, on the day you sent them." />
      {error && <p style={{ color: T.danger, fontSize: F.sm, marginBottom: 10 }}>{error}</p>}

      <Card style={{ marginBottom: 20 }}>
        <div style={{ fontWeight: 700, marginBottom: 8 }}>Connection</div>
        {!status.configured ? (
          <p style={{ color: T.muted, fontSize: F.sm, lineHeight: 1.6 }}>
            Not set up. Create a bot with @BotFather in Telegram, add <code>TELEGRAM_BOT_TOKEN=…</code> to <code>.env.local</code> and restart SpendLens. The README has the full steps.
          </p>
        ) : (
          <>
            <Dot ok={status.running && !status.last_error}>
              {status.running ? `Bot running · last checked ${when(status.last_sync)}` : 'Token found, but the bot is not running. Restart SpendLens.'}
              {status.last_error && <span style={{ color: T.warn }}> · {status.last_error}</span>}
            </Dot>
            <Dot ok={status.user_set}>
              {status.user_set ? 'Your Telegram account is linked' : 'No account linked yet: send the bot any message and it replies with the TELEGRAM_USER_ID line to add.'}
            </Dot>
            <Dot ok={status.safety_net && !status.safety_net_error}>
              {status.safety_net ? `Safety net for more than 24 hours off · last reached ${when(status.safety_net_last_ok)}` : 'No safety net: messages sent more than 24 hours before SpendLens starts are lost.'}
              {status.safety_net_error && <span style={{ color: T.warn }}> · {status.safety_net_error}</span>}
            </Dot>
            <Dot ok={status.ai}>
              {status.ai ? 'AI suggests a category when your rules can’t' : 'No AI: when your rules can’t place a message, the bot asks you.'}
            </Dot>
            <p style={{ color: T.muted, fontSize: F.sm, marginTop: 8 }}>{status.added} added so far · {status.needs_category} waiting for a category · {status.failed} unreadable</p>
          </>
        )}
      </Card>

      <Card>
        <div style={{ fontWeight: 700, marginBottom: 10 }}>Waiting for you ({rows.length})</div>
        {rows.length === 0 && <p style={{ color: T.muted, fontSize: F.sm }}>Nothing is waiting.</p>}
        {rows.map(m => {
          const p = pick[m.id] ?? { cat: 0, sub: 0 }
          const options = subs.filter(s => s.category_id === p.cat)
          return (
            <div key={m.id} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, padding: '10px 0', borderTop: `1px solid ${T.hairline}` }}>
              <div style={{ flex: '1 1 240px', minWidth: 0 }}>
                <div style={{ fontWeight: 600 }}>{m.amount != null ? `${fmtFull(m.amount)} · ${m.note || 'no note'}` : m.text || '(not text)'}</div>
                <div style={{ color: T.muted, fontSize: F.sm }}>
                  {m.amount != null ? `for ${m.date} · ` : ''}sent {when(m.sent_at)}
                  {m.status === 'failed' && <span style={{ color: T.warn }}> · {m.error}</span>}
                </div>
              </div>
              {m.amount != null && (
                <>
                  <select style={{ ...input, flex: '0 1 190px', width: 'auto' }} aria-label="Category" value={p.cat}
                    onChange={e => setPick(x => ({ ...x, [m.id]: { cat: Number(e.target.value), sub: 0 } }))}>
                    <option value={0}>Category…</option>
                    {cats.map(c => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}
                  </select>
                  <select style={{ ...input, flex: '0 1 190px', width: 'auto' }} aria-label="Sub-category" value={p.sub} disabled={options.length === 0}
                    onChange={e => setPick(x => ({ ...x, [m.id]: { ...p, sub: Number(e.target.value) } }))}>
                    <option value={0}>No sub-category</option>
                    {options.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                  <button style={btn(true)} disabled={!p.cat} onClick={() => add(m)}>Add</button>
                </>
              )}
              <button style={dangerBtn} onClick={() => dismiss(m)}>Dismiss</button>
            </div>
          )
        })}
      </Card>
    </div>
  )
}
