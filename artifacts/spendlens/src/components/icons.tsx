// One small set of line icons, drawn the same on every OS (emoji are not). They take the text colour and scale with
// `size`. Category icons stay emoji: those are the user's own data.
import type { CSSProperties, ReactNode } from 'react'

interface IconProps { size?: number; style?: CSSProperties; title?: string }

const make = (body: ReactNode) => function Icon({ size = 16, style, title }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"
      role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true} style={{ flexShrink: 0, verticalAlign: '-0.15em', ...style }}>
      {body}
    </svg>
  )
}

export const IconLock = make(<><rect x="4.5" y="10.5" width="15" height="10" rx="2" /><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" /></>)
export const IconUser = make(<><circle cx="12" cy="8" r="3.6" /><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0" /></>)
export const IconUsers = make(<><circle cx="9" cy="8.5" r="3.2" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><path d="M16 5.6a3.2 3.2 0 0 1 0 5.8" /><path d="M18 14.6a6.5 6.5 0 0 1 3.5 5.4" /></>)
export const IconChevronDown = make(<path d="M6 9l6 6 6-6" />)
export const IconSearch = make(<><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4.2-4.2" /></>)
export const IconDownload = make(<><path d="M12 4v11" /><path d="M7.5 11l4.5 4.5 4.5-4.5" /><path d="M5 19.5h14" /></>)
export const IconPlus = make(<><path d="M12 5v14" /><path d="M5 12h14" /></>)
export const IconClose = make(<><path d="M6 6l12 12" /><path d="M18 6L6 18" /></>)
export const IconTrash = make(<><path d="M4.5 7h15" /><path d="M9.5 7V4.5h5V7" /><path d="M6.5 7l1 12.5h9l1-12.5" /><path d="M10 11v5.5" /><path d="M14 11v5.5" /></>)
export const IconClock = make(<><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>)
export const IconUndo = make(<><path d="M8.5 5L4 9.5 8.5 14" /><path d="M4 9.5h9.5a6 6 0 0 1 0 12H9" /></>)
export const IconSignOut = make(<><path d="M10 4.5H6a1.5 1.5 0 0 0-1.5 1.5v12A1.5 1.5 0 0 0 6 19.5h4" /><path d="M15 8l4 4-4 4" /><path d="M19 12H9.5" /></>)
export const IconKey = make(<><circle cx="8" cy="15.5" r="4" /><path d="M11 12.5l8.5-8.5" /><path d="M16 7.5l2.5 2.5" /></>)
export const IconGear = make(<><circle cx="12" cy="12" r="3.2" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h0a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h0a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v0a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /></>)

// Admin menu
export const IconFolder = make(<path d="M3.5 7A1.5 1.5 0 0 1 5 5.5h4l2 2.5h8A1.5 1.5 0 0 1 20.5 9.5v8A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5z" />)
export const IconTag = make(<><path d="M3.5 12.5V5A1.5 1.5 0 0 1 5 3.5h7.5l8 8a1.5 1.5 0 0 1 0 2.1l-6.9 6.9a1.5 1.5 0 0 1-2.1 0z" /><circle cx="8" cy="8" r="1.3" /></>)
export const IconTarget = make(<><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="4.5" /><circle cx="12" cy="12" r="0.8" /></>)
export const IconBell = make(<><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z" /><path d="M10 21a2.2 2.2 0 0 0 4 0" /></>)
export const IconLayers = make(<><path d="M12 3.5l9 4.5-9 4.5-9-4.5z" /><path d="M3 12.5l9 4.5 9-4.5" /><path d="M3 16.5l9 4.5 9-4.5" /></>)
export const IconColumns = make(<><rect x="3.5" y="4.5" width="17" height="15" rx="1.5" /><path d="M9.2 4.5v15" /><path d="M14.8 4.5v15" /></>)
export const IconFlag = make(<><path d="M5.5 21V4" /><path d="M5.5 4.5h12l-2.5 4 2.5 4h-12" /></>)
export const IconTrend = make(<><path d="M3.5 17l6-6 4 4 7-7.5" /><path d="M15.5 7.5h5v5" /></>)
export const IconCard = make(<><rect x="2.5" y="5.5" width="19" height="13" rx="2" /><path d="M2.5 10h19" /><path d="M6.5 14.5h4" /></>)
export const IconPalette = make(<><path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.4 0 2-.9 2-1.9 0-1.6-1.2-1.9-1.2-3.1 0-1 .8-1.8 1.9-1.8H17a3.5 3.5 0 0 0 3.5-3.5c0-3.7-3.8-6.7-8.5-6.7z" /><circle cx="7.8" cy="11.5" r="1" /><circle cx="10.5" cy="7.6" r="1" /><circle cx="15" cy="7.8" r="1" /></>)
export const IconDatabase = make(<><ellipse cx="12" cy="6" rx="7.5" ry="2.8" /><path d="M4.5 6v6c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8V6" /><path d="M4.5 12v6c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8v-6" /></>)
export const IconStar = make(<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.8z" />)
export const IconSend = make(<><path d="M20.5 3.5L3.5 10.5l6.5 2.5 2.5 6.5z" /><path d="M10 13l4.5-4.5" /></>)
export const IconInbox = make(<><path d="M3.5 13l3-8h11l3 8v5A1.5 1.5 0 0 1 19 19.5H5A1.5 1.5 0 0 1 3.5 18z" /><path d="M3.5 13h5l1.2 2.5h4.6l1.2-2.5h5" /></>)

/** The SpendLens mark: a lens over a rising line, in the theme's two accents. */
export function Logo({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" style={{ flexShrink: 0 }}>
      <defs>
        <linearGradient id="sl-logo" x1="3" y1="3" x2="21" y2="21" gradientUnits="userSpaceOnUse">
          <stop stopColor="var(--accent)" /><stop offset="1" stopColor="var(--accent2)" />
        </linearGradient>
      </defs>
      <circle cx="10.5" cy="10.5" r="7.5" stroke="url(#sl-logo)" strokeWidth="2.2" />
      <path d="M16.2 16.2L21 21" stroke="url(#sl-logo)" strokeWidth="2.6" strokeLinecap="round" />
      <path d="M6.8 12.6l2.6-2.8 2 1.8 2.9-3.6" stroke="var(--accent)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}
