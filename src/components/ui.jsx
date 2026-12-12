import React, { createContext, useContext, useEffect, useRef, useState } from 'react'
import { speak, ttsSupported } from '../lib/tts.js'
import { useStore } from '../lib/store.jsx'

// ---------- icons (simple line icons, drawn here so the app needs no icon font) ----------
const c = (x, y, r) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`
const ICONS = {
  home: 'M3 11l9-8 9 8v9h-6v-6H9v6H3z',
  today: 'M3 5h18v16H3zM3 10h18M8 3v4M16 3v4',
  families: 'M9 2h6v5H9zM3 16h6v5H3zM15 16h6v5h-6zM12 7v5M6 16v-4h12v4',
  explorer: `${c(12, 12, 9)}M15.5 8.5l-2 5-5 2 2-5z`,
  cards: 'M3 7h14v13H3zM7 7V3h14v13h-4',
  review: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7',
  affixes: 'M4 7h4a2 2 0 1 1 4 0h4v4a2 2 0 1 0 0 4v4H4z',
  ielts: `${c(12, 9, 6)}M9 14l-2 7 5-3 5 3-2-7`,
  speaking: 'M9 6a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0zM5 11a7 7 0 0 0 14 0M12 18v3',
  tests: 'M3 3h18v18H3zM8 12l3 3 5-6',
  notebook: 'M5 4h14v16H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11M9 8h6',
  analytics: 'M4 20V4M4 20h16M8 16v-5M12 16V8M16 16v-9',
  settings: `M4 6h9M19 6h1M4 12h3M13 12h7M4 18h11M20 18h0${c(16, 6, 2)}${c(10, 12, 2)}${c(17, 18, 2)}`,
  search: `${c(11, 11, 7)}M16.5 16.5L21 21`,
  volume: 'M4 9v6h4l5 4V5L8 9zM16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11',
  star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z',
  x: 'M6 6l12 12M18 6L6 18',
  menu: 'M4 6h16M4 12h16M4 18h16',
  moon: 'M20 14A8 8 0 1 1 10 4a6.5 6.5 0 0 0 10 10z',
  sun: `${c(12, 12, 4)}M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4`,
  check: 'M5 12l5 5 9-10',
  right: 'M9 5l7 7-7 7',
  left: 'M15 5l-7 7 7 7',
  down: 'M5 9l7 7 7-7',
  open: 'M7 17 17 7M9 7h8v8',
  collapse: 'M19 12H5M11 6l-6 6 6 6',
  sliders: 'M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1M15 4v4M9 10v4M17 16v4',
  level: 'M4 20V10M10 20V4M16 20v-8M22 20H2',
  tag: 'M3 12V4h8l10 10-8 8L3 12zM7.5 8.5h.01',
  globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
  plus: 'M12 5v14M5 12h14',
  edit: 'M4 20h4l11-11-4-4L4 16zM13 7l4 4',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  download: 'M12 3v12M7 10l5 5 5-5M4 20h16',
  upload: 'M12 16V4M7 9l5-5 5 5M4 20h16',
  play: 'M7 4l12 8-12 8z',
  info: `${c(12, 12, 9)}M12 11v6M12 7.5v.5`,
  keyboard: 'M2 6h20v12H2zM6 10h1M10 10h1M14 10h1M18 10h1M7 14h10',
  flame: 'M12 3c1 4 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-5 1-9z',
  clock: `${c(12, 12, 9)}M12 7v5l3 2`,
  copy: 'M8 8h12v12H8zM16 8V4H4v12h4',
  target: `${c(12, 12, 9)}${c(12, 12, 5)}${c(12, 12, 1)}`,
  swap: 'M4 8h14l-3-3M20 16H6l3 3',
  bn: 'M4 6h16M8 6v12M8 12c4-3 8 0 6 4M17 6v12',
  pen: 'M4 20l4-1L19 8l-3-3L5 16zM14 7l3 3',
  reading: 'M3 5h6a3 3 0 0 1 3 3v12a2 2 0 0 0-2-2H3zM21 5h-6a3 3 0 0 0-3 3v12a2 2 0 0 1 2-2h7z',
  route: `${c(6, 18, 2)}${c(18, 6, 2)}M8 18h7a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h7`,
  bookmark: 'M6 4h12v17l-6-4-6 4z',
  user: `${c(12, 8, 4)}M4 21a8 8 0 0 1 16 0`,
  cloud: 'M7 18a4 4 0 0 1-.5-8A6 6 0 0 1 18 9.5 4.3 4.3 0 0 1 17.5 18z',
  flag: 'M5 21V4M5 4h12l-2 4 2 4H5',
  graph: `${c(12, 12, 2.5)}${c(5, 5, 2)}${c(19, 6, 2)}${c(6, 19, 2)}${c(19, 18, 2)}M10.2 10.2 6.5 6.5M13.9 10.4l3.6-3M10.3 13.9 7.3 17.4M14 13.7l3.5 3`,
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
  external: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  logout: 'M9 4H5v16h4M15 8l4 4-4 4M19 12H9',
  sidebar: 'M3 4h18v16H3zM9 4v16',
  heart: 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z',
  code: 'M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0',
}

export function Icon({ name, size = 18, fill = false }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={fill ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ICONS[name] || ICONS.info} />
    </svg>
  )
}

// ---------- app-wide UI helpers (navigation, word dialog, toast, confirm) ----------
export const UICtx = createContext(null)
export const useUI = () => useContext(UICtx)

export function Modal({ title, onClose, children, foot, narrow }) {
  const ref = useRef(null)
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }
    window.addEventListener('keydown', onKey, true)
    const prev = document.activeElement
    if (ref.current) ref.current.focus()
    return () => { window.removeEventListener('keydown', onKey, true); if (prev && prev.focus) prev.focus() }
  }, [onClose])
  return (
    <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className={`modal${narrow ? ' narrow' : ''}`} role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : 'Dialog'} tabIndex={-1} ref={ref}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="btn ghost icon" onClick={onClose} aria-label="Close"><Icon name="x" /></button>
        </div>
        <div className="modal-body">{children}</div>
        {foot && <div className="modal-foot">{foot}</div>}
      </div>
    </div>
  )
}

export function Tabs({ tabs, value, onChange }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={value === t.id} className={`tab${value === t.id ? ' on' : ''}`} onClick={() => onChange(t.id)}>
          {t.name}{t.count !== undefined ? <span className="faint"> {t.count}</span> : null}
        </button>
      ))}
    </div>
  )
}

export function Switch({ checked, onChange, label, id }) {
  return (
    <label className="switch" htmlFor={id}>
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="track" />
      <span>{label}</span>
    </label>
  )
}

export function Bar({ value, max = 100, tone = '' }) {
  const w = max ? Math.max(0, Math.min(100, (value / max) * 100)) : 0
  return <div className={`bar ${tone}`} role="progressbar" aria-valuenow={Math.round(w)} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${w}%` }} /></div>
}

// A whole number counts up to its value when it appears. Anything else is shown as it is.
// The number shown at the end is always the real one; the count is only how it arrives.
export function CountUp({ value }) {
  const whole = typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value) && value > 0
  const [shown, setShown] = useState(whole ? 0 : value)
  useEffect(() => {
    if (!whole || (typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches) || typeof requestAnimationFrame === 'undefined') { setShown(value); return undefined }
    let raf = 0
    const t0 = performance.now()
    const step = (now) => {
      const p = Math.min(1, (now - t0) / 500)
      setShown(Math.round(value * (1 - Math.pow(1 - p, 3))))
      if (p < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [value, whole])
  return <>{whole ? shown : value}</>
}

export function Tile({ label, value, sub, tone }) {
  return (
    <div className="card tile">
      <span className="cap">{label}</span>
      <span className="big" style={tone ? { color: `var(--${tone})` } : null}><CountUp value={value} /></span>
      {sub ? <span className="sub">{sub}</span> : null}
    </div>
  )
}

// The Lexivane symbol, from the brand files in public/brand.
const LOGO_SYMBOL = 'M16 21L71 21L71 214L130 155L130 21L186 21L186 80L171 135L71 235L71 245L82 245L184 143L243 132L304 132L304 188L160 188L103 245L171 245L204 299L16 299Z M257 25L296 64L245 115L190 128L203 79Z M189 245L268 245L301 299L223 299Z'
const LOGO_WORD = 'M370.0 208.0L395.5 208.0L395.5 66.1L370.0 66.1Z M517.6 166.1C518.4 162.3 518.6 160.0 518.6 156.2C518.6 123.3 495.4 99.1 463.7 99.1C432.4 99.1 407.6 123.9 407.6 155.2C407.6 186.3 432.8 210.5 465.2 210.5C482.7 210.5 496.3 204.2 507.5 191.3C511.5 186.3 514.2 181.9 515.9 176.5L488.1 176.5C481.6 184.2 475.2 187.1 464.7 187.1C449.5 187.1 438.4 179.0 435.3 166.1ZM434.5 143.7C438.5 129.9 448.9 122.6 464.1 122.6C479.8 122.6 490.2 130.0 493.5 143.7Z M519.2 208.0L549.9 208.0L572.2 171.5L594.4 208.0L625.2 208.0L587.3 153.1L619.8 101.6L591.0 101.6L572.2 133.7L553.0 101.6L524.2 101.6L556.8 153.1Z M634.0 208.0L659.5 208.0L659.5 101.6L634.0 101.6ZM634.0 90.1L659.5 90.1L659.5 66.1L634.0 66.1Z M710.8 208.0L731.2 208.0L774.0 101.6L745.2 101.6L721.0 172.1L696.4 101.6L668.0 101.6Z M886.7 101.6L863.2 101.6L863.2 115.8C854.4 104.1 843.9 99.1 828.5 99.1C797.0 99.1 774.4 122.8 774.4 155.2C774.4 187.3 796.8 210.5 827.9 210.5C842.9 210.5 853.1 205.9 863.2 194.2L863.2 208.0L886.7 208.0ZM831.2 122.6C849.4 122.6 862.5 136.2 862.5 155.6C862.5 163.3 859.4 172.1 854.8 177.5C849.6 183.8 841.4 187.1 831.6 187.1C812.9 187.1 800.1 174.4 800.1 155.8C800.1 136.4 812.9 122.6 831.2 122.6Z M903.8 208.0L929.3 208.0L929.3 157.9C929.3 143.7 930.3 137.5 933.5 132.4C937.6 126.0 944.1 122.6 952.3 122.6C959.1 122.6 964.2 124.9 967.7 129.3C971.2 133.9 972.7 141.8 972.7 156.0L972.7 208.0L998.2 208.0L998.2 151.0C998.2 132.0 996.3 122.8 990.5 114.5C983.6 104.5 972.1 99.1 957.3 99.1C945.0 99.1 936.8 102.6 927.4 111.8L927.4 101.6L903.8 101.6Z M1121.5 166.1C1122.3 162.3 1122.4 160.0 1122.4 156.2C1122.4 123.3 1099.2 99.1 1067.5 99.1C1036.2 99.1 1011.5 123.9 1011.5 155.2C1011.5 186.3 1036.6 210.5 1069.1 210.5C1086.5 210.5 1100.2 204.2 1111.3 191.3C1115.3 186.3 1118.0 181.9 1119.8 176.5L1091.9 176.5C1085.4 184.2 1079.1 187.1 1068.5 187.1C1053.3 187.1 1042.2 179.0 1039.1 166.1ZM1038.4 143.7C1042.4 129.9 1052.8 122.6 1067.9 122.6C1083.7 122.6 1094.0 130.0 1097.3 143.7Z'
export function Logo({ size = 26, className = 'brand-mark' }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 320 320" fill="none" aria-hidden="true">
      <path fill="currentColor" d={LOGO_SYMBOL} />
    </svg>
  )
}
// The word "lexivane" as drawn in the logo. It takes the text colour, so it works on light and dark.
export function Wordmark({ height = 15, className = 'brand-word', label = 'Lexivane' }) {
  return (
    <svg className={className} height={height} viewBox="366 62 764 152" fill="none" role="img" aria-label={label}>
      <path fill="currentColor" d={LOGO_WORD} />
    </svg>
  )
}

export function Skeleton({ w = '100%', h = 14, style }) {
  return <span className="sk" style={{ width: w, height: h, ...style }} aria-hidden="true" />
}

// Segmented control: a small set of mutually exclusive views.
export function Seg({ options, value, onChange, label }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} type="button" aria-pressed={value === o.id} onClick={() => onChange(o.id)}>{o.icon ? <Icon name={o.icon} size={14} /> : null}{o.name}</button>
      ))}
    </div>
  )
}

export function Field({ label, help, children, id }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children}
      {help ? <span className="help">{help}</span> : null}
    </div>
  )
}

export function SpeakBtn({ text, label = 'Listen', small = true, withText = false }) {
  const { s } = useStore()
  const ui = useUI()
  const say = (e) => {
    e.stopPropagation()
    const ok = speak(text, { rate: s.settings.ttsRate, voiceURI: s.settings.ttsVoice })
    if (!ok && ui) ui.toast('This browser has no speech voice. Use the pronunciation guide instead.')
  }
  return (
    <button className={`btn ${small ? 'sm' : ''} ${withText ? '' : 'icon'} ghost`} onClick={say} aria-label={`${label}: ${text}`} title={ttsSupported ? 'Listen' : 'Speech is not supported in this browser'}>
      <Icon name="volume" size={small ? 16 : 20} />{withText ? label : null}
    </button>
  )
}

export function Empty({ title, children, action }) {
  return (
    <div className="card empty">
      <h3>{title}</h3>
      {children ? <p>{children}</p> : null}
      {action ? <div style={{ marginTop: 12 }}>{action}</div> : null}
    </div>
  )
}

// Sentence with one word highlighted.
export function Marked({ text, hit }) {
  if (!hit) return <>{text}</>
  return <>{text.slice(0, hit.start)}<mark>{text.slice(hit.start, hit.end)}</mark>{text.slice(hit.end)}</>
}

export function useKey(handler, deps = []) {
  useEffect(() => {
    const on = (e) => {
      const tag = (e.target && e.target.tagName) || ''
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target && e.target.isContentEditable)
      handler(e, typing)
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
}

export function useNow(ms = 30000) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(t)
  }, [ms])
  return now
}

// Text export that also works where downloads are blocked: download + copy.
export function ExportBox({ title, filename, text, mime, onClose }) {
  const ui = useUI()
  const [msg, setMsg] = useState('')
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setMsg('Copied to the clipboard.') }
    catch (e) { setMsg('Copy was blocked. Select the text below and copy it by hand.') }
  }
  const save = async () => {
    const { download } = await import('../lib/io.js')
    setMsg(download(filename, text, mime) ? `Download started: ${filename}. If nothing arrives, use Copy.` : 'The download was blocked here. Use Copy instead.')
  }
  return (
    <Modal title={title} onClose={onClose} foot={<>
      <button className="btn" onClick={copy}><Icon name="copy" />Copy</button>
      <button className="btn primary" onClick={save}><Icon name="download" />Download file</button>
    </>}>
      <p className="muted small">{filename} · {(text.length / 1024).toFixed(1)} KB</p>
      {msg ? <div className="note accent">{msg}</div> : null}
      <textarea className="textarea" readOnly value={text.length > 200000 ? text.slice(0, 200000) + '\n… (preview shortened; Copy and Download include everything)' : text} style={{ minHeight: 200, fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 12 }} onFocus={(e) => e.target.select()} aria-label="Export preview" />
      {ui ? null : null}
    </Modal>
  )
}
