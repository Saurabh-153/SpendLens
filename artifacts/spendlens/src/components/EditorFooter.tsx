import { useState } from 'react'
import { F, T } from '../theme'
import { btn, dangerBtn, smallBtn } from './ui'

/** The bottom of an add / edit form: the error, Delete (asks once more in place) when there is something to delete,
 *  Cancel and the submit button. */
export default function EditorFooter({ error, busy, submit, deleteAsk, onDelete, onClose }: {
  error: string; busy: boolean; submit: string; deleteAsk: string; onDelete?: () => void; onClose: () => void
}) {
  const [confirm, setConfirm] = useState(false)
  return (
    <>
      {error && <div role="alert" style={{ color: T.negative, fontSize: F.sm, marginBottom: 10 }}>{error}</div>}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        {onDelete && !confirm && <button type="button" style={dangerBtn} disabled={busy} onClick={() => setConfirm(true)}>Delete</button>}
        {onDelete && confirm && (
          <>
            <span style={{ fontSize: F.sm, color: T.muted }}>{deleteAsk}</span>
            <button type="button" style={{ ...dangerBtn, background: T.danger, color: '#fff', borderColor: T.danger }} disabled={busy} onClick={onDelete}>Yes, delete</button>
            <button type="button" style={smallBtn} onClick={() => setConfirm(false)}>Keep</button>
          </>
        )}
        <div style={{ flex: 1 }} />
        <button type="button" style={btn()} onClick={onClose}>Cancel</button>
        <button type="submit" style={{ ...btn(true), opacity: busy ? 0.6 : 1 }} disabled={busy}>{submit}</button>
      </div>
    </>
  )
}
