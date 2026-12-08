import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import Admin from './components/Admin'
import Cards from './components/Cards'
import ChangePassword from './components/ChangePassword'
import DatabaseBanner from './components/DatabaseBanner'
import Expense from './components/Expense'
import FeedbackHost from './components/feedback'
import HeroPeek from './components/HeroPeek'
import Investments from './components/Investments'
import { IconChevronDown, IconGear, IconKey, IconLock, IconSignOut, IconUser, Logo } from './components/icons'
import LockedModule from './components/LockedModule'
import Login from './components/Login'
import Overview from './components/Overview'
import Tooltips from './components/Tooltips'
import { Skeleton } from './components/ui'
import { useAuth } from './auth'
import type { ModuleId } from './api'
import { NAVIGATE, navigate, param } from './nav'
import { NAV_H, F, T } from './theme'
import { subscribeTheme, themeVersion } from './themeStore'
import { useNarrow } from './useNarrow'

type Page = 'overview' | 'expense' | 'holdings' | 'cards' | 'admin'
// `modules`: a page opens for anyone who has at least one of them (Overview shows whatever the person has).
const PAGES: { id: Page; label: string; modules: ModuleId[] }[] = [
  { id: 'overview', label: 'Overview', modules: [] },
  { id: 'expense', label: 'Expense', modules: ['expense'] },
  { id: 'holdings', label: 'Investments', modules: ['holdings', 'ledger'] },
  { id: 'cards', label: 'Cards', modules: ['cards'] },
]

/** Older addresses still work. The Dashboard page became part of Expense and Investments; MF Analysis and Ledger
 *  became tabs of Investments (their own tabs moved from ?tab= to ?view=). */
function moveOldLinks() {
  const u = new URL(location.href), p = u.searchParams.get('page'), tab = u.searchParams.get('tab')
  if (p === 'dashboard') {
    if (tab === 'portfolio' || tab === 'exposure') {
      u.searchParams.set('page', 'holdings')
      u.searchParams.set('tab', tab === 'portfolio' ? 'outlook' : 'allocation')
    } else {
      u.searchParams.set('page', 'expense')
      u.searchParams.delete('tab')
    }
  } else if (p === 'mf' || p === 'ledger') {
    u.searchParams.set('page', 'holdings')
    u.searchParams.set('tab', p)
    if (tab) u.searchParams.set('view', tab); else u.searchParams.delete('view')
  } else return
  history.replaceState(null, '', u)
}

function pageFromUrl(): Page {
  moveOldLinks()
  const p = param('page')
  return p === 'expense' || p === 'holdings' || p === 'cards' || p === 'admin' ? p : 'overview'
}

export default function App() {
  const { me, loading } = useAuth()
  if (loading) return <Splash />
  if (!me) return <Login />
  return <Shell />
}

/** The frame of the app while the session is being checked, so the first paint is not a blank page. */
function Splash() {
  return (
    <div style={{ minHeight: '100vh' }} role="status" aria-label="Loading">
      <div style={{ height: NAV_H, display: 'flex', alignItems: 'center', gap: 14, padding: '0 20px', background: T.surface, borderBottom: `1px solid ${T.hairline}` }}>
        <Logo /><Skeleton w={90} h={14} /><Skeleton w={70} h={14} /><Skeleton w={70} h={14} />
      </div>
      <div style={{ padding: 20, display: 'grid', gap: 14 }}>
        <Skeleton w={200} h={24} />
        <Skeleton h={90} /><Skeleton h={220} />
      </div>
    </div>
  )
}

function Shell() {
  const { me, can, logout } = useAuth()
  const [page, setPage] = useState<Page>(pageFromUrl)
  const [visit, setVisit] = useState(0)   // bumps on Back / Forward, so the page re-reads its tab from the address
  const [pwOpen, setPwOpen] = useState(false)
  const narrow = useNarrow(760)
  const themeKey = useSyncExternalStore(subscribeTheme, themeVersion)   // remount on a theme change so accent colours refresh

  useEffect(() => {
    const onNavigate = () => { setPage(pageFromUrl()); window.scrollTo(0, 0) }
    const onPop = () => { setPage(pageFromUrl()); setVisit(v => v + 1) }
    window.addEventListener(NAVIGATE, onNavigate)
    window.addEventListener('popstate', onPop)
    return () => { window.removeEventListener(NAVIGATE, onNavigate); window.removeEventListener('popstate', onPop) }
  }, [])

  const go = (p: Page, tool?: string, tab?: string) => navigate(p, { tool, tab })
  const needed = PAGES.find(p => p.id === page)   // undefined for the admin page
  const locked = (p: { modules: ModuleId[] }) => p.modules.length > 0 && !p.modules.some(can)
  return (
    <div key={themeKey} style={{ minHeight: '100vh' }}>
      <nav aria-label="Main" style={{ position: 'sticky', top: 0, zIndex: 50, height: NAV_H, display: 'flex', alignItems: 'center', gap: 4, padding: narrow ? '0 8px 0 12px' : '0 14px 0 20px', background: 'var(--nav-bg, var(--surface))', backdropFilter: 'var(--nav-blur, none)', WebkitBackdropFilter: 'var(--nav-blur, none)', borderBottom: `1px solid ${T.hairline}` }}>
        <button type="button" className="brand plain" onClick={() => go('overview')} aria-label="SpendLens: overview"
          style={{ display: 'inline-flex', alignItems: 'center', gap: 8, border: 'none', background: 'none', color: T.text, cursor: 'pointer', fontWeight: 700, fontSize: F.md, padding: '6px 4px', marginRight: narrow ? 4 : 16, borderRadius: 8 }}>
          <Logo />{!narrow && 'SpendLens'}
        </button>
        <div className="no-scrollbar" style={{ display: 'flex', alignItems: 'stretch', height: NAV_H, overflowX: 'auto', minWidth: 0, flex: 1 }}>
          {PAGES.map(p => (
            <button key={p.id} type="button" className="nav-link plain" aria-current={page === p.id ? 'page' : undefined} onClick={() => go(p.id)} style={{
              display: 'inline-flex', alignItems: 'center', gap: 5, padding: narrow ? '0 10px' : '0 14px', background: 'none', border: 'none', cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0,
              fontSize: F.md, fontWeight: 'var(--display-weight, 500)' as unknown as number, fontFamily: 'var(--font-display, inherit)',
              color: page === p.id ? T.text : T.muted, boxShadow: `inset 0 -2px 0 ${page === p.id ? T.accent : 'transparent'}`,
            }}>{locked(p) && <IconLock size={12} title="Not enabled for your account" />}{p.label}</button>
          ))}
        </div>
        <UserMenu name={me?.name || me?.email || ''} email={me?.email ?? ''} compact={narrow} onPassword={() => setPwOpen(true)} onSignOut={() => logout()} />
        <button type="button" className="gear-btn" onClick={() => go('admin')} title="Admin & settings" aria-label="Admin and settings" aria-current={page === 'admin' ? 'page' : undefined} style={{
          position: 'relative', width: 38, height: 38, borderRadius: 10, border: 'none', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
          color: page === 'admin' ? T.accent : T.muted, background: page === 'admin' ? T.surface2 : 'transparent',
        }}>
          {!!me?.pending_requests && <span title={`${me.pending_requests} access request(s) waiting`} style={{ position: 'absolute', top: 1, right: 0, minWidth: 16, height: 16, padding: '0 4px', borderRadius: 8, background: T.warn, color: '#fff', fontSize: F.xs, fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>{me.pending_requests}</span>}
          <IconGear size={22} />
        </button>
      </nav>
      <DatabaseBanner />
      <main key={visit}>
        {needed && locked(needed) ? <LockedModule module={needed.modules[0]} /> : <>
          {page === 'overview' && <Overview />}
          {page === 'expense' && <Expense onNavigate={go} />}
          {page === 'holdings' && <Investments />}
          {page === 'cards' && <Cards />}
          {page === 'admin' && <Admin />}
        </>}
      </main>
      <HeroPeek />
      <FeedbackHost />
      <Tooltips />
      {pwOpen && <ChangePassword onClose={() => setPwOpen(false)} />}
    </div>
  )
}

/** The signed-in person, top right: their name opens a small menu with Change password and Sign out. */
function UserMenu({ name, email, compact, onPassword, onSignOut }: { name: string; email: string; compact: boolean; onPassword: () => void; onSignOut: () => void }) {
  const [open, setOpen] = useState(false)
  const wrap = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (e: Event) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', away)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc) }
  }, [open])
  const pick = (f: () => void) => () => { setOpen(false); f() }
  return (
    <div ref={wrap} style={{ position: 'relative', flexShrink: 0 }}>
      <button type="button" aria-haspopup="menu" aria-expanded={open} aria-label={`Account: ${name}`} onClick={() => setOpen(o => !o)} style={{
        display: 'inline-flex', alignItems: 'center', gap: 7, height: 34, padding: compact ? '0 8px' : '0 8px 0 10px', borderRadius: 9, border: 'none', cursor: 'pointer',
        background: open ? T.surface2 : 'transparent', color: T.muted, fontSize: F.sm, fontWeight: 500, maxWidth: 220,
      }}>
        <IconUser size={16} />
        {!compact && <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</span>}
        <IconChevronDown size={13} />
      </button>
      {open && (
        <div role="menu" style={{ position: 'absolute', right: 0, top: 40, minWidth: 210, padding: 6, borderRadius: 10, background: T.surface, border: `1px solid ${T.border}`, boxShadow: '0 12px 32px var(--shadow)', zIndex: 60 }}>
          <div style={{ padding: '6px 10px 8px', borderBottom: `1px solid ${T.hairline}`, marginBottom: 4 }}>
            <div style={{ fontSize: F.sm, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis' }}>{name}</div>
            {email && email !== name && <div style={{ fontSize: F.xs, color: T.muted, overflow: 'hidden', textOverflow: 'ellipsis' }}>{email}</div>}
          </div>
          <button type="button" role="menuitem" className="menu-item plain" onClick={pick(onPassword)}><IconKey size={15} /> Change password</button>
          <button type="button" role="menuitem" className="menu-item plain" onClick={pick(onSignOut)}><IconSignOut size={15} /> Sign out</button>
        </div>
      )}
    </div>
  )
}
