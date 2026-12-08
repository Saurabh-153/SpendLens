import { useState, type CSSProperties, type ReactNode } from 'react'
import { F, T } from '../theme'
import { card, label as labelStyle, tabular } from './ui'

/** A block of KPI tiles that folds into one line. `storageKey` remembers the choice per place; `line` is what the
 *  one-line view shows, `children` the tiles. `ariaLabel` names the one-line view when the heading alone would not. */
export default function KpiSection({ storageKey, label, ariaLabel = label, more = 'Show all KPIs', gap = 20, line, children }: {
  storageKey: string; label: string; ariaLabel?: string; more?: string; gap?: number; line: ReactNode; children: ReactNode
}) {
  const [compact, setCompact] = useState(() => { try { return localStorage.getItem(storageKey) === '1' } catch { return false } })
  const flip = () => setCompact(c => { try { localStorage.setItem(storageKey, c ? '0' : '1') } catch { /* storage unavailable */ } return !c })
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 6 }}>
        <span style={labelStyle}>{label}</span>
        <button type="button" onClick={flip} style={{ border: 'none', background: 'none', cursor: 'pointer', color: T.accent, fontSize: F.sm, fontWeight: 600, padding: '2px 4px' }}>
          {compact ? more : 'Show less'}
        </button>
      </div>
      {compact
        ? <section aria-label={ariaLabel} style={{ ...card, padding: '10px 14px', display: 'flex', alignItems: 'center', gap: `8px ${gap}px`, flexWrap: 'wrap', fontSize: F.sm }}>{line}</section>
        : children}
    </div>
  )
}

/** One "Label value" pair in the one-line view. */
export function LineItem({ label, children, color }: { label: string; children: ReactNode; color?: string }) {
  return <span style={{ color: T.muted, whiteSpace: 'nowrap' }}>{label} <b style={{ color: color ?? T.text, fontWeight: 600, ...tabular }}>{children}</b></span>
}

/** The look of a KPI tile and of its figure, for tiles that are not a plain box (Overview's are buttons). */
export const tileBox: CSSProperties = { ...card, padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }
export const tileValue: CSSProperties = { fontFamily: 'var(--font-display, inherit)', fontSize: F.xl, fontWeight: 700, letterSpacing: -0.3, lineHeight: 1.15, ...tabular }

export function Tile({ name, value, children }: { name: string; value: ReactNode; children?: ReactNode }) {
  return (
    <div style={tileBox}>
      <div style={labelStyle}>{name}</div>
      <div style={tileValue}>{value}</div>
      {children}
    </div>
  )
}

/** A thin progress bar (0-100). `mark` draws a line across it at that percentage, such as a plan or today's pace. */
export function Meter({ pct, color, title, mark, style }: { pct: number; color: string; title: string; mark?: number; style?: CSSProperties }) {
  return (
    <div role="img" aria-label={title} title={title} style={{ position: 'relative', height: 6, borderRadius: 3, background: T.surface2, margin: '6px 0 0', ...style }}>
      <div style={{ width: `${Math.max(0, Math.min(100, pct))}%`, height: '100%', background: color, borderRadius: 3 }} />
      {mark != null && <div style={{ position: 'absolute', top: -3, bottom: -3, left: `${Math.min(100, mark)}%`, width: 2, background: T.text, opacity: 0.6 }} />}
    </div>
  )
}

/** A small filled line chart that stretches to its container; draws `empty` until there are two points. */
export function Spark({ points, label, color = T.accent, h = 36, dot = true, empty = null, style }: {
  points: number[]; label?: string; color?: string; h?: number; dot?: boolean; empty?: ReactNode; style?: CSSProperties
}) {
  if (points.length < 2) return <>{empty}</>
  const W = 200, last = points.length - 1
  const lo = Math.min(...points), hi = Math.max(...points)
  const x = (i: number) => (i / last) * (W - 6) + 3
  const y = (v: number) => 5 + (1 - (v - lo) / (hi - lo || 1)) * (h - 10)
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p).toFixed(1)}`).join('')
  return (
    <svg viewBox={`0 0 ${W} ${h}`} preserveAspectRatio="none" role="img" aria-label={label} style={{ display: 'block', width: '100%', height: h, ...style }}>
      <path d={`${d}L${x(last)},${h}L${x(0)},${h}Z`} fill={color} opacity="0.12" />
      <path d={d} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" />
      {dot && <circle cx={x(last)} cy={y(points[last])} r="3" fill={color} />}
    </svg>
  )
}
