import { useEffect, useState } from 'react'
import { getStatus, type DbStatus } from '../api'
import { ago } from '../dates'
import { F, T } from '../theme'

/** Shown on every page while PostgreSQL is down and the app is serving its read-only SQLite copy. */
export default function DatabaseBanner() {
  const [status, setStatus] = useState<DbStatus | null>(null)
  useEffect(() => {
    let live = true
    const poll = () => getStatus().then(s => { if (live) setStatus(s) }).catch(() => {})
    poll()
    const id = setInterval(poll, 60000)
    return () => { live = false; clearInterval(id) }
  }, [])
  if (status?.mode !== 'read-only-fallback') return null
  return (
    <div role="status" style={{
      display: 'flex', alignItems: 'center', gap: 10, padding: '9px 20px', fontSize: F.sm, lineHeight: 1.45,
      background: `${T.warn}1f`, borderBottom: `1px solid ${T.warn}66`, color: T.text,
    }}>
      <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: '50%', background: T.warn, flexShrink: 0 }} />
      <span>
        <b>PostgreSQL is unavailable</b>: you're viewing a read-only copy from {ago(status.mirror?.updated_at, 'an unknown time')}.
        Changes are disabled until it reconnects.
      </span>
    </div>
  )
}
