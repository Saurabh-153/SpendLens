// One tooltip for the whole app. Anything with a `title` gets it: this component lifts the title off the element
// while the pointer (or keyboard focus) is on it, so the browser's slow grey box never shows, and draws its own.
// It appears quickly on hover, on keyboard focus, and on a long press on touch screens, where `title` never shows.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

interface Tip { text: string; x: number; top: number; bottom: number }

const HOVER_MS = 280, PRESS_MS = 450, TOUCH_STAY_MS = 2600

export default function Tooltips() {
  const [tip, setTip] = useState<Tip | null>(null)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let el: Element | null = null, saved = '', timer = 0, touch = false

    const release = () => {
      window.clearTimeout(timer)
      // hand the title back unless React has written a new one meanwhile
      if (el && saved && !el.hasAttribute('title') && el.isConnected) el.setAttribute('title', saved)
      el = null; saved = ''
      setTip(null)
    }
    const hold = (target: EventTarget | null, wait: number) => {
      const next = target instanceof Element ? target.closest('[title]') : null
      if (next === el && el) return
      release()
      const text = next?.getAttribute('title')
      if (!next || !text) return
      el = next; saved = text
      next.removeAttribute('title')
      if (!next.getAttribute('aria-label') && !next.textContent?.trim()) next.setAttribute('aria-label', text)   // an icon-only control keeps its name
      timer = window.setTimeout(() => {
        if (!el?.isConnected) return
        const r = el.getBoundingClientRect()
        setTip({ text, x: r.left + r.width / 2, top: r.top, bottom: r.bottom })
      }, wait)
    }

    const over = (e: PointerEvent) => { if (e.pointerType !== 'touch') hold(e.target, HOVER_MS) }
    const out = (e: PointerEvent) => { if (e.pointerType !== 'touch' && el && !(e.relatedTarget instanceof Node && el.contains(e.relatedTarget))) release() }
    const down = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') { release(); return }
      touch = true
      hold(e.target, PRESS_MS)
    }
    const up = () => {
      if (!touch) return
      touch = false
      window.clearTimeout(timer)
      timer = window.setTimeout(release, TOUCH_STAY_MS)
    }
    const focus = (e: FocusEvent) => { if (e.target instanceof Element && e.target.matches(':focus-visible')) hold(e.target, 0) }

    document.addEventListener('pointerover', over)
    document.addEventListener('pointerout', out)
    document.addEventListener('pointerdown', down)
    document.addEventListener('pointerup', up)
    document.addEventListener('pointercancel', release)
    document.addEventListener('focusin', focus)
    document.addEventListener('focusout', release)
    document.addEventListener('keydown', release)
    window.addEventListener('scroll', release, true)
    return () => {
      release()
      document.removeEventListener('pointerover', over)
      document.removeEventListener('pointerout', out)
      document.removeEventListener('pointerdown', down)
      document.removeEventListener('pointerup', up)
      document.removeEventListener('pointercancel', release)
      document.removeEventListener('focusin', focus)
      document.removeEventListener('focusout', release)
      document.removeEventListener('keydown', release)
      window.removeEventListener('scroll', release, true)
    }
  }, [])

  // Place it above the element (below when there is no room), kept inside the window.
  useLayoutEffect(() => {
    const b = box.current
    if (!b || !tip) return
    const w = b.offsetWidth, h = b.offsetHeight, gap = 8
    const left = Math.min(Math.max(tip.x - w / 2, 8), window.innerWidth - w - 8)
    const above = tip.top - h - gap
    b.style.left = `${left}px`
    b.style.top = `${above >= 4 ? above : Math.min(tip.bottom + gap, window.innerHeight - h - 4)}px`
    b.style.opacity = '1'
  }, [tip])

  if (!tip) return null
  return <div ref={box} role="tooltip" className="tip" style={{ left: 0, top: 0, opacity: 0 }}>{tip.text}</div>
}
