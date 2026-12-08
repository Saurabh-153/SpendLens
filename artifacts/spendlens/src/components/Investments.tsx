import { useState } from 'react'
import type { ModuleId } from '../api'
import { useAuth } from '../auth'
import { param, setParams } from '../nav'
import { NAV_H, F, T } from '../theme'
import Holdings, { type HoldingsTab } from './Holdings'
import { IconLock } from './icons'
import Ledger from './Ledger'
import LockedModule from './LockedModule'
import MfAnalysis from './MfAnalysis'

type Tab = HoldingsTab | 'mf' | 'ledger'
const TABS: { id: Tab; label: string; module: ModuleId }[] = [
  { id: 'portfolio', label: 'Holdings & Returns', module: 'holdings' },
  { id: 'allocation', label: 'Asset Mix & Rebalancing', module: 'holdings' },
  { id: 'outlook', label: 'Goals & Forecast', module: 'holdings' },
  { id: 'mf', label: 'MF Analysis', module: 'holdings' },
  { id: 'ledger', label: 'Ledger', module: 'ledger' },
]

/** Everything about investments on one page: the holdings and their three views, MF Analysis and the stock Ledger.
 *  The tab is in the address (?page=holdings&tab=…), so each one can be bookmarked and Back steps through them. */
export default function Investments() {
  const { can } = useAuth()
  const [tab, setTab] = useState<Tab>(() => {
    const t = param('tab')
    if (TABS.some(x => x.id === t)) return t as Tab
    return TABS.find(x => can(x.module))?.id ?? 'portfolio'   // no tab named: the first one this person has
  })
  const pick = (t: Tab) => {
    setParams({ page: 'holdings', tab: t === 'portfolio' ? null : t, view: null })
    setTab(t)
  }
  const current = TABS.find(t => t.id === tab)!
  return (
    <>
      <div role="tablist" aria-label="Investments" className="no-scrollbar" style={{
        position: 'sticky', top: NAV_H, zIndex: 40, display: 'flex', gap: 2, padding: '0 14px', overflowX: 'auto',
        background: `color-mix(in srgb, ${T.bg} 92%, transparent)`, backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)', borderBottom: `1px solid ${T.border}`,
      }}>
        {TABS.map(t => (
          <button key={t.id} type="button" role="tab" className="nav-link plain" aria-selected={tab === t.id} onClick={() => pick(t.id)} style={{
            display: 'inline-flex', alignItems: 'center', gap: 5, border: 'none', background: 'transparent', padding: '11px 12px', fontSize: F.md, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0,
            color: tab === t.id ? T.text : T.muted, boxShadow: `inset 0 -2px 0 ${tab === t.id ? T.accent : 'transparent'}`,
          }}>{!can(t.module) && <IconLock size={12} title="Not enabled for your account" />}{t.label}</button>
        ))}
      </div>
      {!can(current.module) ? <LockedModule module={current.module} />
        : tab === 'mf' ? <MfAnalysis />
          : tab === 'ledger' ? <Ledger />
            : <Holdings tab={tab} />}
    </>
  )
}
