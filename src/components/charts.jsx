// Small SVG charts: one scale per chart, hover values, optional table view.
import React, { useState } from 'react'

function niceMax(v) {
  if (v <= 5) return 5
  const p = Math.pow(10, Math.floor(Math.log10(v)))
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p
  return 10 * p
}

function useTip() {
  const [tip, setTip] = useState(null)
  return { tip, setTip, node: tip ? <div className="tip" style={{ left: `${tip.x}%`, top: `${tip.y}%` }}>{tip.text}</div> : null }
}

// data: [{ label, value, tip? }]
export function BarChart({ data, height = 170, color = 'var(--series-1)', unit = '', highlightLast = false, labelEvery = 1 }) {
  const { setTip, node } = useTip()
  const W = 640
  const H = height
  const pad = { l: 34, r: 8, t: 10, b: 24 }
  const max = niceMax(Math.max(1, ...data.map((d) => d.value)))
  const iw = W - pad.l - pad.r
  const ih = H - pad.t - pad.b
  const step = iw / data.length
  const bw = Math.min(34, step - 2)
  const ticks = [0, max / 2, max]
  return (
    <div className="chart" onMouseLeave={() => setTip(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Bar chart">
        {ticks.map((t) => {
          const y = pad.t + ih - (t / max) * ih
          return <g key={t}><line className="grid-line" x1={pad.l} x2={W - pad.r} y1={y} y2={y} /><text x={pad.l - 6} y={y + 4} textAnchor="end">{Math.round(t)}</text></g>
        })}
        {data.map((d, i) => {
          const h = (d.value / max) * ih
          const x = pad.l + i * step + (step - bw) / 2
          const y = pad.t + ih - h
          const r = Math.min(4, h)
          return (
            <g key={i}>
              {d.value > 0 && <path d={`M${x} ${y + h}V${y + r}a${r} ${r} 0 0 1 ${r} ${-r}h${bw - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}V${y + h}z`} fill={color} opacity={highlightLast && i !== data.length - 1 ? 0.55 : 1} />}
              {i % labelEvery === 0 && <text x={x + bw / 2} y={H - 7} textAnchor="middle">{d.label}</text>}
              <rect className="hit" x={pad.l + i * step} y={pad.t} width={step} height={ih}
                onMouseEnter={() => setTip({ x: ((x + bw / 2) / W) * 100, y: (y / H) * 100, text: d.tip || `${d.label}: ${d.value}${unit}` })} />
            </g>
          )
        })}
      </svg>
      {node}
    </div>
  )
}

// series: [{ name, color, values: number[] }], labels: string[]
export function LineChart({ series, labels, height = 190, unit = '', labelEvery = 1, max: fixedMax }) {
  const { setTip, node } = useTip()
  const [hover, setHover] = useState(null)
  const W = 640
  const H = height
  const pad = { l: 34, r: 12, t: 10, b: 24 }
  const n = labels.length
  const max = fixedMax || niceMax(Math.max(1, ...series.flatMap((s) => s.values)))
  const iw = W - pad.l - pad.r
  const ih = H - pad.t - pad.b
  const X = (i) => pad.l + (n <= 1 ? iw / 2 : (i / (n - 1)) * iw)
  const Y = (v) => pad.t + ih - (v / max) * ih
  const ticks = [0, max / 2, max]
  return (
    <div className="stack-s">
      {series.length > 1 && <div className="legend">{series.map((s) => <span key={s.name}><i style={{ background: s.color }} />{s.name}</span>)}</div>}
      <div className="chart" onMouseLeave={() => { setTip(null); setHover(null) }}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Line chart">
          {ticks.map((t) => <g key={t}><line className="grid-line" x1={pad.l} x2={W - pad.r} y1={Y(t)} y2={Y(t)} /><text x={pad.l - 6} y={Y(t) + 4} textAnchor="end">{Math.round(t)}{unit}</text></g>)}
          {labels.map((l, i) => (i % labelEvery === 0 ? <text key={i} x={X(i)} y={H - 7} textAnchor="middle">{l}</text> : null))}
          {hover !== null && <line className="grid-line" x1={X(hover)} x2={X(hover)} y1={pad.t} y2={pad.t + ih} />}
          {series.map((s) => (
            <g key={s.name}>
              <path d={s.values.map((v, i) => `${i ? 'L' : 'M'}${X(i)} ${Y(v)}`).join('')} fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" />
              <circle cx={X(n - 1)} cy={Y(s.values[n - 1])} r="4" fill={s.color} stroke="var(--surface)" strokeWidth="2" />
              {hover !== null && <circle cx={X(hover)} cy={Y(s.values[hover])} r="4" fill={s.color} stroke="var(--surface)" strokeWidth="2" />}
            </g>
          ))}
          {labels.map((l, i) => (
            <rect key={i} className="hit" x={X(i) - iw / Math.max(1, n - 1) / 2} y={pad.t} width={iw / Math.max(1, n - 1)} height={ih}
              onMouseEnter={() => { setHover(i); setTip({ x: (X(i) / W) * 100, y: (Math.min(...series.map((s) => Y(s.values[i]))) / H) * 100, text: `${l} · ${series.map((s) => `${s.name}: ${s.values[i]}${unit}`).join(' · ')}` }) }} />
          ))}
        </svg>
        {node}
      </div>
    </div>
  )
}

export function Ring({ value, size = 84, color = 'var(--accent)', label }) {
  const r = (size - 10) / 2
  const circ = 2 * Math.PI * r
  const v = Math.max(0, Math.min(100, value || 0))
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${label || 'Progress'}: ${v}%`}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-2)" strokeWidth="8" />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth="8" strokeLinecap="round" strokeDasharray={`${(v / 100) * circ} ${circ}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      <text x="50%" y="50%" dominantBaseline="central" textAnchor="middle" style={{ fill: 'var(--ink)', fontSize: size * 0.24, fontWeight: 700, fontFamily: 'var(--font-display)' }}>{v}%</text>
    </svg>
  )
}

// A card that can show its numbers as a chart or as a table.
export function ChartCard({ title, sub, children, columns, rows }) {
  const [table, setTable] = useState(false)
  return (
    <div className="card">
      <div className="card-head">
        <div><h3>{title}</h3>{sub ? <p className="small muted">{sub}</p> : null}</div>
        {rows ? <button className="btn sm ghost" onClick={() => setTable(!table)}>{table ? 'Show chart' : 'Show table'}</button> : null}
      </div>
      {table && rows ? (
        <div className="table-wrap" style={{ maxHeight: 260, overflowY: 'auto' }}>
          <table><thead><tr>{columns.map((c, i) => <th key={c} className={i ? 'n' : ''}>{c}</th>)}</tr></thead>
            <tbody>{rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j} className={j ? 'n' : ''}>{v}</td>)}</tr>)}</tbody></table>
        </div>
      ) : children}
    </div>
  )
}

// Activity calendar: one square per day, darker = more work.
export function Heat({ days }) {
  const max = Math.max(1, ...days.map((d) => d.value))
  return (
    <div className="heat" role="img" aria-label="Daily activity for the last weeks">
      {days.map((d) => (
        <i key={d.key} title={`${d.key}: ${d.value} answers`} style={d.value ? { background: 'var(--series-1)', opacity: 0.3 + 0.7 * (d.value / max) } : null} />
      ))}
    </div>
  )
}
