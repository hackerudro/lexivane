// Chart forms the administration sections need on top of src/components/charts.jsx.
// Same conventions: one scale per chart, thin marks, hover values, numbers in the mono
// font, and every chart sits in a ChartCard that can show the same numbers as a table.
// A second series is told apart by a dashed line and a label at its end, never by colour alone.
import React, { useState } from 'react'
import { fmtInt } from './shared.jsx'

function niceMax(v) {
  if (v <= 5) return 5
  const p = Math.pow(10, Math.floor(Math.log10(v)))
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p
  return 10 * p
}

// series: [{ name, values: (number|null)[] }] (one or two), labels: string[] of the same length.
// A null value means "not measured": the line breaks there and the tip says so. It is never drawn as zero.
const has = (v) => v !== null && v !== undefined && Number.isFinite(Number(v))
const lastMeasured = (values) => { for (let i = values.length - 1; i >= 0; i--) if (has(values[i])) return i; return -1 }
function linePath(values, X, Y) {
  let d = ''
  let pen = false
  values.forEach((v, i) => {
    if (!has(v)) { pen = false; return }
    d += `${pen ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(v).toFixed(1)}`
    pen = true
  })
  return d
}
export function Trend({ series, labels, height = 180, unit = '' }) {
  const [hover, setHover] = useState(null)
  const W = 640
  const H = height
  const two = series.length > 1
  const pad = { l: 40, r: two ? 118 : 52, t: 10, b: 24 }
  const n = labels.length
  const max = niceMax(Math.max(1, ...series.flatMap((s) => s.values.map((v) => Number(v) || 0))))
  const iw = W - pad.l - pad.r
  const ih = H - pad.t - pad.b
  const X = (i) => pad.l + (n <= 1 ? iw / 2 : (i / (n - 1)) * iw)
  const Y = (v) => pad.t + ih - ((Number(v) || 0) / max) * ih
  const ticks = [0, max / 2, max]
  const every = Math.max(1, Math.ceil(n / 6))
  // end labels, pushed apart when the two lines finish close together
  const last = series.map((s) => lastMeasured(s.values))
  const ends = series.map((s, si) => Y(last[si] < 0 ? 0 : s.values[last[si]]))
  if (two && Math.abs(ends[0] - ends[1]) < 13) { const mid = (ends[0] + ends[1]) / 2; const up = ends[0] <= ends[1] ? 0 : 1; ends[up] = mid - 7; ends[1 - up] = mid + 7 }
  const color = (i) => (i === 0 ? 'var(--series-1)' : 'var(--series-2)')
  const tipText = hover === null ? '' : `${labels[hover]} · ${series.map((s) => `${two ? `${s.name}: ` : ''}${has(s.values[hover]) ? `${fmtInt(s.values[hover])}${unit}` : 'not measured'}`).join(' · ')}`
  if (!n) return <p className="small muted">No data for this period.</p>
  if (last.every((i) => i < 0)) return <p className="small muted">Not measured in this period.</p>
  const hoverYs = hover === null ? [] : series.filter((s) => has(s.values[hover])).map((s) => Y(s.values[hover]))
  return (
    <div className="chart" onMouseLeave={() => setHover(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Line chart: ${series.map((s) => s.name).join(' and ')}. Use “Show table” for the numbers.`}>
        {ticks.map((t) => <g key={t}><line className="grid-line" x1={pad.l} x2={W - pad.r} y1={Y(t)} y2={Y(t)} /><text x={pad.l - 6} y={Y(t) + 4} textAnchor="end">{fmtInt(Math.round(t))}</text></g>)}
        {labels.map((l, i) => (i % every === 0 ? <text key={i} x={X(i)} y={H - 7} textAnchor={i === 0 ? 'start' : 'middle'}>{l}</text> : null))}
        {hover !== null ? <line className="grid-line" x1={X(hover)} x2={X(hover)} y1={pad.t} y2={pad.t + ih} /> : null}
        {series.map((s, si) => (
          <g key={s.name}>
            <path d={linePath(s.values, X, Y)} fill="none" stroke={color(si)} strokeWidth="1.75" strokeLinejoin="round" strokeDasharray={si ? '5 4' : undefined} />
            {last[si] >= 0 ? <circle cx={X(last[si])} cy={Y(s.values[last[si]])} r="3" fill={color(si)} stroke="var(--surface)" strokeWidth="1.5" /> : null}
            {last[si] >= 0 ? <text x={X(last[si]) + 8} y={ends[si] + 4} style={{ fill: 'var(--ink)' }}>{two ? `${s.name} ` : ''}{fmtInt(s.values[last[si]])}{unit}</text> : null}
            {hover !== null && has(s.values[hover]) ? <circle cx={X(hover)} cy={Y(s.values[hover])} r="3.5" fill={color(si)} stroke="var(--surface)" strokeWidth="1.5" /> : null}
          </g>
        ))}
        {labels.map((l, i) => (
          <rect key={i} className="hit" x={X(i) - iw / Math.max(1, n - 1) / 2} y={pad.t} width={iw / Math.max(1, n - 1)} height={ih} onMouseEnter={() => setHover(i)} />
        ))}
      </svg>
      {hover !== null ? <div className="tip" style={{ left: `${(X(hover) / W) * 100}%`, top: `${((hoverYs.length ? Math.min(...hoverYs) : pad.t + ih / 2) / H) * 100}%` }}>{tipText}</div> : null}
    </div>
  )
}

// rows: [{ label, value, note? }]. Horizontal bars with the value written at the end of each row.
// `of` gives every row a share ("42%") of that number; without it only the count is shown.
export function HBars({ rows, of, labelWidth = 150, empty = 'No data yet.' }) {
  const list = Array.isArray(rows) ? rows : []
  if (!list.length) return <p className="small muted">{empty}</p>
  const max = Math.max(1, of || 0, ...list.map((r) => Number(r.value) || 0))
  return (
    <div className="stack-s" role="list">
      {list.map((r) => {
        const v = Number(r.value) || 0
        return (
          <div key={r.label} role="listitem" style={{ display: 'grid', gridTemplateColumns: `minmax(90px, ${labelWidth}px) minmax(40px, 1fr) auto`, gap: 10, alignItems: 'center', fontSize: 'var(--t-sm)' }}>
            <span className="trunc" title={r.label}>{r.label}</span>
            <span style={{ height: 6, background: 'var(--surface-3)', borderRadius: 2, overflow: 'hidden' }} aria-hidden="true"><span style={{ display: 'block', height: '100%', width: `${(v / max) * 100}%`, background: 'var(--series-1)' }} /></span>
            <span className="mono" style={{ minWidth: 76, textAlign: 'end' }}>{fmtInt(v)}{of ? <span className="faint"> {Math.round((v / of) * 100)}%</span> : null}{r.note ? <span className="faint"> {r.note}</span> : null}</span>
          </div>
        )
      })}
    </div>
  )
}
