import { useState } from 'react'
import { ScatterChart, Scatter, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceArea, ReferenceLine, ResponsiveContainer } from 'recharts'
import QuadrantLabel from './QuadrantLabel'
import { AVERAGE_OPPONENT, CORNERS, EASIER, TOUGHER, axisPct, changeText, scheduleScale } from '../utils/schedule'
import { teamLogoUrl } from '../utils/teamLogo'

const pct = v => (v * 100).toFixed(1) + '%'
const color = tone => `rgb(var(--corner-${tone}))`
// Counted from the middle, so the 50% tick always stays.
const everyOther = ticks => ticks.filter((_, i) => (i - (ticks.length - 1) / 2) % 2 === 0)

function Dot({ cx, cy, payload, size, highlightSize, highlightId, front, hoveredId, clickable }) {
  if (cx == null) return null
  const highlighted = payload.id === highlightId
  const faded = highlightId != null && !highlighted && !(front && payload.id === hoveredId)
  const side = highlighted ? highlightSize : size
  return (
    <g data-team={payload.abbr} opacity={faded ? 0.45 : 1} style={{ filter: faded ? 'grayscale(1)' : undefined, pointerEvents: front ? 'none' : undefined, cursor: clickable ? 'pointer' : undefined }}>
      {front && highlighted && <circle cx={cx} cy={cy} r={side / 2 + 5} fill="rgb(var(--bg))" stroke="rgb(var(--accent))" strokeWidth={3} />}
      <image href={teamLogoUrl(payload.abbr)} x={cx - side / 2} y={cy - side / 2} width={side} height={side} />
    </g>
  )
}

function Tip({ active, payload, hiddenId }) {
  const t = active ? payload?.[0]?.payload : null
  if (!t || t.id === hiddenId) return null
  return (
    <div className="bg-bg border border-rule rounded-sm px-3 py-2 text-sm num">
      <p className="font-semibold">{t.name} <span className="font-normal text-muted">{t.record}</span></p>
      <p>Played <span className="font-semibold">{pct(t.x)}</span> <span className="text-muted">{t.playedRankText}</span></p>
      <p>Left <span className="font-semibold">{pct(t.y)}</span> <span className="text-muted">{t.leftRankText}</span></p>
      <p className="text-muted">{changeText(t.change)}</p>
    </div>
  )
}

export default function ScheduleChart({ teams, highlightId, onPick, hideTipId, logoSize, highlightSize, caption, className = 'h-[420px] sm:h-[600px]', label }) {
  const [hoveredId, setHoveredId] = useState(null)
  const [narrow, setNarrow] = useState(false)
  const size = logoSize ?? (narrow ? 22 : 36)
  const xScale = scheduleScale(teams.map(t => t.x))
  const yScale = scheduleScale(teams.map(t => t.y))

  const axis = { type: 'number', tick: { fill: 'rgb(var(--muted))', fontSize: 12 }, stroke: 'rgb(var(--line))', tickFormatter: axisPct, interval: 0 }
  const area = corner => (
    <ReferenceArea key={corner.tone}
      x1={corner.right ? AVERAGE_OPPONENT : xScale.domain[0]} x2={corner.right ? xScale.domain[1] : AVERAGE_OPPONENT}
      y1={corner.bottom ? yScale.domain[0] : AVERAGE_OPPONENT} y2={corner.bottom ? AVERAGE_OPPONENT : yScale.domain[1]}
      fill={color(corner.tone)} fillOpacity={0.12} stroke="none"
      label={<QuadrantLabel lines={corner.lines} right={corner.right} bottom={corner.bottom} color={color(corner.tone)} />} />
  )
  // A second, pointer-transparent layer lifts the hovered and highlighted logos without moving the one under the pointer.
  const front = [teams.find(t => t.id === highlightId), teams.find(t => t.id === hoveredId && t.id !== highlightId)].filter(Boolean)
  // A highlight that never changes can also sit on top of the pointer layer, so its own tooltip is reachable.
  const points = onPick ? teams : [...teams].sort((a, b) => (a.id === highlightId) - (b.id === highlightId))
  const id = point => (point.payload ?? point).id
  const shape = { size, highlightSize: highlightSize ?? size, highlightId, clickable: !!onPick }
  const easier = <span className="font-semibold" style={{ color: color('green') }}>{EASIER}<span className="hidden sm:inline"> schedule</span></span>
  const tougher = <span className="font-semibold" style={{ color: color('red') }}>{TOUGHER}<span className="hidden sm:inline"> schedule</span> →</span>

  return (
    <figure>
      <div className="flex">
        <div className="flex items-center justify-between text-xs [writing-mode:vertical-rl] rotate-180 pt-8">
          {easier}
          <span className="text-muted">SoS Left</span>
          {tougher}
        </div>
        <div className={`flex-1 min-w-0 ${className}`} role="img" aria-label={label}>
          <ResponsiveContainer width="100%" height="100%" onResize={width => setNarrow(width < 520)}>
            <ScatterChart margin={{ top: 12, right: 12, bottom: 0, left: 0 }}>
              <CartesianGrid strokeDasharray="2 4" stroke="rgb(var(--line))" />
              <XAxis {...axis} dataKey="x" domain={xScale.domain} ticks={narrow ? everyOther(xScale.ticks) : xScale.ticks} />
              <YAxis {...axis} dataKey="y" domain={yScale.domain} ticks={yScale.ticks} width={40} />
              {CORNERS.map(area)}
              <ReferenceLine x={AVERAGE_OPPONENT} stroke="rgb(var(--muted))" strokeDasharray="4 4" />
              <ReferenceLine y={AVERAGE_OPPONENT} stroke="rgb(var(--muted))" strokeDasharray="4 4" />
              <Tooltip content={<Tip hiddenId={hideTipId} />} cursor={false} />
              <Scatter data={points} shape={<Dot {...shape} />} isAnimationActive={false}
                onClick={onPick && (point => onPick(id(point)))}
                onMouseEnter={point => setHoveredId(id(point))} onMouseLeave={() => setHoveredId(null)} />
              <Scatter data={front} shape={<Dot {...shape} hoveredId={hoveredId} front />} isAnimationActive={false} />
            </ScatterChart>
          </ResponsiveContainer>
        </div>
      </div>
      <div className="flex justify-between gap-2 text-xs pl-16">
        {easier}
        <span className="text-muted">SoS Played</span>
        {tougher}
      </div>
      <figcaption className="text-xs text-muted mt-2">{caption}</figcaption>
    </figure>
  )
}
