import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ScatterChart, Scatter, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceArea, ReferenceLine, ResponsiveContainer } from 'recharts'
import ExportMenu from './ExportMenu'
import QuadrantLabel from './QuadrantLabel'
import { drawChartPlot } from '../utils/chartImage'
import { AVERAGE_OPPONENT, CORNERS, changeText, scheduleScale, scheduleTeams } from '../utils/schedule'
import { seasonLabel } from '../utils/seasons'
import { teamLogoUrl } from '../utils/teamLogo'

const pct = v => (v * 100).toFixed(1) + '%'
const axisPct = v => `${Math.round(v * 100)}%`
const EASIER = '← Easier'
const TOUGHER = 'Tougher'
const color = tone => `rgb(var(--corner-${tone}))`
// Counted from the middle, so the 50% tick always stays.
const everyOther = ticks => ticks.filter((_, i) => (i - (ticks.length - 1) / 2) % 2 === 0)

const detailText = t => `${t.name} (${t.record}): played ${pct(t.x)} (${t.playedRankText}), left ${pct(t.y)} (${t.leftRankText}), ${changeText(t.change)}.`

function Dot({ cx, cy, payload, size, pickedId, front, hoveredId }) {
  if (cx == null) return null
  const picked = payload.id === pickedId
  const faded = pickedId != null && !picked && !(front && payload.id === hoveredId)
  return (
    <g data-team={payload.abbr} opacity={faded ? 0.35 : 1} style={{ filter: faded ? 'grayscale(1)' : undefined, pointerEvents: front ? 'none' : undefined, cursor: 'pointer' }}>
      {front && picked && <circle cx={cx} cy={cy} r={size / 2 + 5} fill="rgb(var(--bg))" stroke="rgb(var(--accent))" strokeWidth={3} />}
      <image href={teamLogoUrl(payload.abbr)} x={cx - size / 2} y={cy - size / 2} width={size} height={size} />
    </g>
  )
}

function Tip({ active, payload, pickedId }) {
  const t = active ? payload?.[0]?.payload : null
  if (!t || t.id === pickedId) return null
  return (
    <div className="bg-bg border border-rule rounded-sm px-3 py-2 text-sm num">
      <p className="font-semibold">{t.name} <span className="font-normal text-muted">{t.record}</span></p>
      <p>Played <span className="font-semibold">{pct(t.x)}</span> <span className="text-muted">{t.playedRankText}</span></p>
      <p>Left <span className="font-semibold">{pct(t.y)}</span> <span className="text-muted">{t.leftRankText}</span></p>
      <p className="text-muted">{changeText(t.change)}</p>
    </div>
  )
}

function scheduleSpec({ teams, rows, season, prefix, source, picked, omitted, caption, xScale, yScale }) {
  const chart = {
    points: teams, league: AVERAGE_OPPONENT, xScale, yScale: { ...yScale, domain: [yScale.domain[1], yScale.domain[0]] },
    focus: picked?.id, logoSize: 36, fadedSize: 36, xTitle: 'SoS Played', yTitle: 'SoS Left', tickFormat: axisPct,
    corners: CORNERS.map(c => ({ ...c, color: `rgb(${c.rgb})`, fill: `rgb(${c.rgb} / 0.1)` })),
    ends: [{ text: `${EASIER} schedule`, color: `rgb(${CORNERS[2].rgb})` }, { text: `${TOUGHER} schedule →`, color: `rgb(${CORNERS[1].rgb})` }],
  }
  const cols = [
    { label: 'Team', desc: 'City plus nickname.', text: r => r.name, logo: r => r.abbr },
    { label: 'Record', desc: 'Wins and losses, then ties when there are any.', text: r => r.record },
    { label: 'SoS Played', desc: 'Strength of the opponents already played: their average PyPAT, leaving out their games against this team. Higher means a harder schedule.', value: r => r.x, text: r => pct(r.x), z: '0.0%' },
    { label: 'Played rank', desc: '1 is the hardest schedule played so far.', value: r => r.playedRank, z: '0' },
    { label: 'SoS Left', desc: 'Strength of the opponents still to play, worked out the same way.', value: r => r.y, text: r => pct(r.y), z: '0.0%' },
    { label: 'Left rank', desc: '1 is the hardest remaining schedule.', value: r => r.leftRank, z: '0' },
    { label: 'Change (pct points)', desc: 'SoS Left minus SoS Played, in percentage points. Positive means tougher ahead.', value: r => r.change * 100, z: '+0.0;-0.0;0.0' },
    { label: 'Corner', desc: 'Where the team sits on the chart. 50% or higher counts as tougher.', text: r => r.corner.label },
  ]
  return {
    name: 'Strength of Schedule',
    qualifier: `${seasonLabel(season)} · Who has the toughest road ahead? · ${Math.max(...rows.map(r => r.gamesPlayed))} games played · SoS from ${source} · sorted by SoS Left, hardest first`,
    description: 'One row per team: the strength of the opponents already played beside the strength of the opponents still to play. 50% is an average opponent.',
    context: [
      ...(picked ? [{ kind: 'summary', text: detailText(picked) }] : []),
      ...(omitted ? [{ kind: 'summary', text: omitted }] : []),
      { kind: 'footnote', text: caption },
    ],
    rows: teams, cols,
    image: { draw: () => ({ height: 670, draw: ctx => drawChartPlot(ctx, 900, 694, chart, 16) }) },
    api: {
      path: '/standings', params: { season },
      fields: {
        Team: 'cityName + " " + displayName', 'SoS Played': `oppPyPat${prefix} (fraction)`, 'SoS Left': `oppPyPatRemaining${prefix} (fraction)`,
        'Change (pct points)': `(oppPyPatRemaining${prefix} - oppPyPat${prefix}) × 100`,
      },
    },
  }
}

export default function ScheduleTab({ rows, season, isCurrent, prefix, source }) {
  const [pickedId, setPickedId] = useState(null)
  const [hoveredId, setHoveredId] = useState(null)
  const [narrow, setNarrow] = useState(false)
  const size = narrow ? 22 : 36
  const teams = scheduleTeams(rows, prefix)

  const message = !isCurrent ? `${seasonLabel(season)} is finished, so there is no schedule left to compare.`
    : rows.every(r => !r.gamesPlayed) ? 'The chart appears once teams have played their first games.'
    : teams.length ? null
    : scheduleTeams(rows, prefix === 'Curr' ? 'Prev' : 'Curr').length ? `Ratings from ${source} are not available.`
    : 'There is no remaining schedule to compare.'
  if (message) return <p className="text-muted">{message}</p>

  const picked = teams.find(t => t.id === pickedId)
  const missing = rows.length - teams.length
  const omitted = missing ? `${missing} ${missing === 1 ? 'team is' : 'teams are'} left out because a schedule strength is missing.` : null
  const caption = `Dashed lines mark 50%, an average opponent. Right of the line, the games played were against tougher opponents; above it, the games left are. Opponent strength comes from ${source}, leaving out each opponent's games against the team itself.`
  const xScale = scheduleScale(teams.map(t => t.x))
  const yScale = scheduleScale(teams.map(t => t.y))
  const spec = scheduleSpec({ teams, rows, season, prefix, source, picked, omitted, caption, xScale, yScale })

  const axis = { type: 'number', tick: { fill: 'rgb(var(--muted))', fontSize: 12 }, stroke: 'rgb(var(--line))', tickFormatter: axisPct, interval: 0 }
  const area = corner => (
    <ReferenceArea key={corner.tone}
      x1={corner.right ? AVERAGE_OPPONENT : xScale.domain[0]} x2={corner.right ? xScale.domain[1] : AVERAGE_OPPONENT}
      y1={corner.bottom ? yScale.domain[0] : AVERAGE_OPPONENT} y2={corner.bottom ? AVERAGE_OPPONENT : yScale.domain[1]}
      fill={color(corner.tone)} fillOpacity={0.12} stroke="none"
      label={<QuadrantLabel lines={corner.lines} right={corner.right} bottom={corner.bottom} color={color(corner.tone)} />} />
  )
  // A second, pointer-transparent layer lifts the hovered and picked logos without moving the one under the pointer.
  const front = [picked, teams.find(t => t.id === hoveredId && t.id !== pickedId)].filter(Boolean)
  const id = point => (point.payload ?? point).id
  const easier = <span className="font-semibold" style={{ color: color('green') }}>{EASIER}<span className="hidden sm:inline"> schedule</span></span>
  const tougher = <span className="font-semibold" style={{ color: color('red') }}>{TOUGHER}<span className="hidden sm:inline"> schedule</span> →</span>

  return (
    <div>
      <h2 className="font-display font-bold uppercase text-2xl mb-2">Who has the toughest road ahead?</h2>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <select className="field" aria-label="Find a team" value={picked?.id ?? ''} onChange={e => setPickedId(e.target.value ? Number(e.target.value) : null)}>
          <option value="">Find a team…</option>
          {[...teams].sort((a, b) => a.name.localeCompare(b.name)).map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        <ExportMenu spec={spec} />
      </div>
      {picked && (
        <div className="text-sm mb-2 border-l-2 border-accent pl-2">
          <p className="num">{detailText(picked)}</p>
          <Link to={`/teams/${picked.abbr}`} className="font-semibold text-accent hover:underline">View team →</Link>
        </div>
      )}
      {omitted && <p className="text-sm text-muted mb-2">{omitted}</p>}
      <figure>
        <div className="flex">
          <div className="flex items-center justify-between text-xs [writing-mode:vertical-rl] rotate-180 pt-8">
            {easier}
            <span className="text-muted">SoS Left</span>
            {tougher}
          </div>
          <div className="flex-1 min-w-0 h-[420px] sm:h-[600px]" role="img" aria-label="Scatter of the strength of each team's schedule so far against the strength of its remaining schedule, one team logo per point, in four corners split at 50%. The team menu gives each team's figures.">
            <ResponsiveContainer width="100%" height="100%" onResize={width => setNarrow(width < 520)}>
              <ScatterChart margin={{ top: 4, right: 12, bottom: 0, left: 0 }}>
                <CartesianGrid strokeDasharray="2 4" stroke="rgb(var(--line))" />
                <XAxis {...axis} dataKey="x" domain={xScale.domain} ticks={narrow ? everyOther(xScale.ticks) : xScale.ticks} />
                <YAxis {...axis} dataKey="y" domain={yScale.domain} ticks={yScale.ticks} width={40} />
                {CORNERS.map(area)}
                <ReferenceLine x={AVERAGE_OPPONENT} stroke="rgb(var(--muted))" strokeDasharray="4 4" />
                <ReferenceLine y={AVERAGE_OPPONENT} stroke="rgb(var(--muted))" strokeDasharray="4 4" />
                <Tooltip content={<Tip pickedId={picked?.id} />} cursor={false} />
                <Scatter data={teams} shape={<Dot size={size} pickedId={picked?.id} />} isAnimationActive={false}
                  onClick={point => setPickedId(current => (current === id(point) ? null : id(point)))}
                  onMouseEnter={point => setHoveredId(id(point))} onMouseLeave={() => setHoveredId(null)} />
                <Scatter data={front} shape={<Dot size={size} pickedId={picked?.id} hoveredId={hoveredId} front />} isAnimationActive={false} />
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
    </div>
  )
}
