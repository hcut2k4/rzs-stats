import { SortTh } from '../components/SortTh'
import { useState, useEffect } from 'react'
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip as RTooltip, ResponsiveContainer } from 'recharts'
import ExportMenu from '../components/ExportMenu'
import { specCols, badgeStatusColumn } from '../utils/exportTable'
import { getSeasons, getAvailableWeeks, getQbLeaderboard, getQbMovement } from '../api/client'
import { TeamLogo } from '../components/TeamLogo'
import PageHeader from '../components/PageHeader'
import InfoTip from '../components/InfoTip'
import Tabs from '../components/Tabs'
import { goodBadColor, divergeColor } from '../utils/heat'
import { lineChartPanel } from '../utils/chartImage'
import { COLORS } from '../utils/chartColors'
import { seasonLabel, seasonNumber } from '../utils/seasons'
import { shortWeekName } from '../utils/playoffRounds'
import { n1, n2, signed2, neonPlayerUrl, TANYA_TIP, RUSHPLUS_TIP, attemptMinimum } from '../utils/qb'

const moveBadges = r => r.rankChange == null ? [{ kind: 'chip', text: 'new', tone: 'muted' }] : r.rankChange === 0 ? [] : [{ kind: 'arrow', dir: r.rankChange > 0 ? 'up' : 'down', text: String(Math.abs(r.rankChange)) }]
const qualificationBadges = r => r.qualified === false ? [{ kind: 'chip', text: 'Unqualified', tone: 'muted' }] : []
const TAKEAWAY = "TANY/A folds a quarterback's rushing into his passing efficiency, so scramblers and pocket passers sit on one scale."
const LEADERBOARD_FOOTNOTE = 'Green = better, red = worse. RUSH+ is adjusted rushing production per passing opportunity, above a 4-yard-per-carry baseline. ~ marks an estimated value. Faded rows are below the attempt minimum.'
const signedMove = v => v == null || v === 0 ? '' : (v > 0 ? '+' : '') + v
const stageLabel = stage => stage === 'regular' ? 'Regular season' : stage === 'playoffs' ? 'Playoffs' : 'Both'
const pct1 = v => v != null ? (v * 100).toFixed(1) + '%' : '—'

const SUFFIXES = new Set(['jr', 'sr', 'ii', 'iii', 'iv', 'v'])

export function nameParts(fullName) {
  const tokens = (fullName ?? '').trim().split(/\s+/).filter(Boolean)
  while (tokens.length > 1 && SUFFIXES.has(tokens[tokens.length - 1].replace(/\./g, '').toLowerCase())) tokens.pop()
  const first = tokens[0] ?? ''
  return { first, last: tokens.length > 1 ? tokens[tokens.length - 1] : first }
}

// Shared last names get a first initial so the chart legend stays unambiguous.
export function chartNames(series) {
  const parts = series.map(s => ({ ...s, ...nameParts(s.playerName) }))
  const counts = {}
  for (const p of parts) counts[p.last] = (counts[p.last] ?? 0) + 1
  return parts
    .map(p => ({ ...p, label: counts[p.last] > 1 ? `${p.first.charAt(0)}. ${p.last}` : p.last }))
    .sort((a, b) => a.last.localeCompare(b.last) || a.first.localeCompare(b.first))
}

const ROUND_NAME = { 18: 'Wild Card', 19: 'Divisional', 20: 'Conference', 22: 'Super Bowl' }

export function weekOptionLabel(week) {
  return week >= 18 ? (ROUND_NAME[week] ?? `Playoff Week ${week + 1}`) : `Week ${week + 1}`
}

export function pointLabel(season, week, showSeason) {
  const w = shortWeekName(week)
  return showSeason ? `S${seasonNumber(season)} ${w}` : w
}

const BASES = [
  { value: 'season', label: 'Season' },
  { value: 'alltime', label: 'All-time' },
]

const WINDOWS = [
  { value: 1, label: 'Last week' },
  { value: 4, label: 'Last 4 weeks' },
  { value: 999, label: 'From start' },
]

const PRESETS = [
  { value: 'efficiency', label: 'Efficiency' },
  { value: 'classic', label: 'Classic' },
  { value: 'rushing', label: 'Rushing' },
  { value: 'all', label: 'All' },
]

const SCOPES = [
  { value: 'week', label: 'Week' },
  { value: 'season', label: 'Season' },
  { value: 'alltime', label: 'All-time' },
]

const STAGES = [
  { value: 'regular', label: 'Regular season' },
  { value: 'playoffs', label: 'Playoffs' },
  { value: 'both', label: 'Both' },
]

const EST_TIP = 'Estimated. Madden does not expose individual sack yardage or lost fumbles, so each is allocated from the team game total — sack yards by share of sacks taken, lost fumbles by share of team fumbles.'

// Column order defines the table; `presets` controls which views show it.
const ALL_COLS = [
  { key: 'rank', desc: 'TANY/A rank among qualified quarterbacks; unqualified quarterbacks have an empty rank.', value: row => row.rank, z: '0', tx: (_, i, row) => row.rank ?? '', label: '#', fmt: (_, i, row) => row.rank ?? '', stickyLeft: 'left-0', w: 'w-10', presets: ['efficiency', 'classic', 'rushing', 'all'], sortable: false },
  { key: 'rankChange', desc: 'Places gained or lost since last week. \'new\' means unranked last week.', tx: signedMove, value: row => row.rankChange, z: '+0;-0;0', badges: moveBadges, image: { value: undefined, text: r => r.rankChange === 0 ? '—' : ' ' }, label: 'Rank change', presets: ['efficiency', 'classic', 'rushing', 'all'], fmt: v => <Move value={v} /> },
  {
    key: 'playerName', desc: 'Quarterback name.', tx: v => v, align: 'left', label: 'QB', stickyLeft: 'left-10', presets: ['efficiency', 'classic', 'rushing', 'all'],
    fmt: (v, _, row) => (
      <a
        href={neonPlayerUrl(row.rosterId)}
        target="_blank"
        rel="noreferrer"
        aria-label={`${v} on NeonSportz`} title={`${v} on NeonSportz`}
        className="flex items-center gap-2 hover:text-accent"
      >
        <TeamLogo abbr={row.teamAbbr} size={20} />
        <span className="font-semibold">{v}</span>
        <span className="text-muted text-xs">{row.teamAbbr}</span>
      </a>
    ),
  },
  { key: 'gamesPlayed', desc: 'Number of games played by the quarterback.', value: row => row.gamesPlayed, z: '0', label: 'GP', presets: ['efficiency', 'classic', 'rushing', 'all'], group: 'Volume', groupStart: true },
  { key: 'passAtt', desc: 'Number of pass attempts.', value: row => row.passAtt, z: '0', label: 'Att', presets: ['efficiency', 'classic', 'rushing', 'all'], group: 'Volume' },
  { key: 'tanya', value: row => row.tanya, z: '0.00', label: 'TANY/A', fmt: n2, heat: 'higher', presets: ['efficiency', 'classic', 'rushing', 'all'], group: 'Efficiency', groupStart: true, title: TANYA_TIP },
  { key: 'anya', value: row => row.anya, z: '0.00', label: 'ANY/A', fmt: n2, heat: 'higher', presets: ['efficiency', 'all'], group: 'Efficiency', title: 'Adjusted net yards per dropback: passing only, with sacks, touchdowns and interceptions built in. Higher is better.' },
  { key: 'rushValue', value: row => row.rushValue, z: '+0.00;-0.00;0.00', label: 'RUSH+', fmt: signed2, heat: 'higher', presets: ['efficiency', 'rushing', 'all'], group: 'Efficiency', title: RUSHPLUS_TIP },
  { key: 'passerRating', desc: 'Passer rating calculated from completion rate, yards per attempt, touchdown rate and interception rate.', value: row => row.passerRating, z: '0.0', label: 'Rating', fmt: n1, heat: 'higher', presets: ['classic', 'all'], group: 'Efficiency' },
  { key: 'passComp', desc: 'Number of completed passes.', value: row => row.passComp, z: '0', label: 'Cmp', presets: ['classic', 'all'], group: 'Passing', groupStart: true },
  { key: 'passYds', desc: 'Yards gained on completed passes.', value: row => row.passYds, z: '0', label: 'Yds', heat: 'higher', presets: ['classic', 'all'], group: 'Passing' },
  { key: 'passTd', desc: 'Number of passing touchdowns.', value: row => row.passTd, z: '0', label: 'TD', heat: 'higher', presets: ['classic', 'all'], group: 'Passing' },
  { key: 'passInt', desc: 'Number of interceptions thrown.', value: row => row.passInt, z: '0', label: 'INT', heat: 'lower', presets: ['classic', 'all'], group: 'Passing' },
  { key: 'tdPct', desc: 'Passing touchdowns divided by pass attempts; empty when there are no attempts.', value: row => row.tdPct, z: '0.0%', label: 'TD%', fmt: pct1, heat: 'higher', presets: ['classic', 'all'], group: 'Passing' },
  { key: 'intPct', desc: 'Interceptions divided by pass attempts; empty when there are no attempts.', value: row => row.intPct, z: '0.0%', label: 'INT%', fmt: pct1, heat: 'lower', presets: ['classic', 'all'], group: 'Passing' },
  { key: 'tdToInt', desc: 'Passing touchdowns divided by interceptions; n/a means no interceptions.', value: row => row.tdToInt, z: '0.0', keepText: true, label: 'TD:INT', fmt: v => v != null ? v.toFixed(1) : 'n/a', heat: 'higher', presets: ['classic', 'all'], group: 'Passing' },
  { key: 'passSacks', desc: 'Number of sacks taken.', value: row => row.passSacks, z: '0', label: 'Sk', heat: 'lower', presets: ['classic', 'all'], group: 'Pressure', groupStart: true },
  { key: 'sackYardsLost', value: row => row.sackYardsLost, z: '0.0', label: '~SkYd', fmt: n1, heat: 'lower', presets: ['classic', 'all'], group: 'Pressure', title: EST_TIP },
  { key: 'fumblesLost', value: row => row.fumblesLost, z: '0.0', label: '~FL', fmt: n1, heat: 'lower', presets: ['classic', 'all'], group: 'Pressure', title: EST_TIP },
  { key: 'rushAtt', desc: 'Number of rushing attempts by the quarterback.', value: row => row.rushAtt, z: '0', label: 'Att', presets: ['rushing', 'all'], group: 'Rushing', groupStart: true },
  { key: 'rushYds', desc: 'Yards gained rushing by the quarterback.', value: row => row.rushYds, z: '0', label: 'Yds', heat: 'higher', presets: ['rushing', 'all'], group: 'Rushing' },
  { key: 'rushYdsPerAtt', desc: 'Rushing yards divided by rushing attempts; empty when there are no attempts.', value: row => row.rushYdsPerAtt, z: '0.0', label: 'YPC', fmt: n1, heat: 'higher', presets: ['rushing', 'all'], group: 'Rushing' },
  { key: 'rushTd', desc: 'Number of rushing touchdowns by the quarterback.', value: row => row.rushTd, z: '0', label: 'TD', heat: 'higher', presets: ['rushing', 'all'], group: 'Rushing' },
]

function Move({ value }) {
  if (value == null) return <span className="text-muted text-xs">new</span>
  if (value === 0) return <span className="text-muted">—</span>
  const up = value > 0
  return (
    <span className={up ? 'text-good' : 'text-bad'}>
      {up ? '▲' : '▼'}{Math.abs(value)}
    </span>
  )
}

function Leaderboard({ rows, preset, sortKey, sortAsc, onSort, scope, params }) {
  const cols = ALL_COLS.filter(c => c.presets.includes(preset))
    .filter(c => c.key !== 'rankChange' || scope !== 'week')

  const groupSpans = []
  for (const col of cols) {
    const g = col.group ?? ''
    const last = groupSpans[groupSpans.length - 1]
    if (last && last.group === g && !col.groupStart) last.span++
    else groupSpans.push({ group: g, span: 1, start: col.groupStart })
  }

  const colValues = {}
  for (const col of cols) {
    if (col.heat) colValues[col.key] = rows.filter(r => r.qualified !== false).map(r => r[col.key])
  }

  const cellColor = (col, val, row) => {
    if (row.qualified === false) return undefined
    if (col.heat === 'diverge') return divergeColor(val, col.divergeLimit ?? 3)
    if (col.heat) return goodBadColor(val, colValues[col.key] ?? [], col.heat)
    return undefined
  }

  const minimum = attemptMinimum(params.scope, params.stage, params.minAtt)
  const slice = params.scope === 'alltime' ? 'All-time' : params.scope === 'week' ? `${seasonLabel(params.season)} · ${weekOptionLabel(params.week)}` : `${seasonLabel(params.season)} · Season`
  const sort = `${ALL_COLS.find(c => c.key === sortKey)?.label} (${sortKey}) ${sortAsc ? 'ascending' : 'descending'}`
  const exportCols = [...cols]
  exportCols.splice(exportCols.findIndex(c => c.key === 'playerName') + 1, 0, {
    key: 'teamAbbr', label: 'Team', logo: r => r.teamAbbr, desc: 'Team abbreviation.', tx: v => v ?? '', align: 'left',
  })
  const exportSpec = {
    name: 'QB Leaderboard',
    qualifier: `${slice} · ${stageLabel(params.stage)} · minimum: ${minimum} · unqualified ${params.includeUnqualified ? 'shown' : 'hidden'} · ${PRESETS.find(p => p.value === preset).label} preset · sorted by ${sort}`,
    description: 'One row per QB, sorted as shown. Qualification defaults to 10 pass attempts for a week, 10 × team games played for a season, or 250 career attempts (50 for all-time playoffs); minAtt overrides the default. Unqualified QBs appear only with Show unqualified enabled and export an empty #.',
    rows,
    guide: specCols(exportCols, cellColor),
    rowMuted: r => r?.qualified === false,
    context: [{ kind: 'summary', text: leaderboardQualifier(params) }, { kind: 'summary', text: TAKEAWAY }, { kind: 'footnote', text: LEADERBOARD_FOOTNOTE }],
    cols: [
      ...specCols(exportCols, cellColor).map(col => col.label === 'QB' ? { ...col, badges: qualificationBadges, weight: () => 'bold' } : col.label === '#' ? { ...col, image: { value: undefined, text: r => r.rank ?? ' ' } } : col),
      ...(scope === 'week' ? [] : [badgeStatusColumn({ label: 'Rank movement', desc: ALL_COLS[1].desc, badges: moveBadges })]),
      badgeStatusColumn({ label: 'Qualification', desc: 'Unqualified means below the attempt minimum.', badges: qualificationBadges }),
    ],
    api: {
      path: '/qb/leaderboard', params,
      note: `Client presentation: preset=${preset}; sorted by ${sort}.`,
      fields: {
        YPC: 'rushYdsPerAtt = rushYds / rushAtt; empty with no rushing attempts',
        'TD%': 'tdPct = passTd / passAtt, a fraction displayed as a percentage',
        'INT%': 'intPct = passInt / passAtt, a fraction displayed as a percentage',
        'TD:INT': 'tdToInt = passTd / passInt; n/a when passInt is zero',
        '~SkYd': 'sackYardsLost, estimated from team sack yardage by share of sacks taken',
        '~FL': 'fumblesLost, estimated from team lost fumbles by share of team fumbles',
      },
    },
  }

  return (
    <>
      <div className="flex items-center justify-end mb-1 min-h-[1.5rem]">
        {rows.length > 0 && <ExportMenu spec={exportSpec} />}
      </div>
      <div className="overflow-x-auto border-y border-rule">
        <table className="w-full text-sm num">
          <thead className="bg-bg">
            <tr className="border-b border-line">
              {groupSpans.map((g, i) => (
                <th key={i} colSpan={g.span} className={`px-2 pt-2 text-left text-[11px] font-bold uppercase tracking-wider text-ink ${g.start ? 'border-l border-rule' : ''}`}>
                  {g.group}
                </th>
              ))}
            </tr>
            <tr className="border-b border-rule">
              {cols.map(col => (
                col.sortable === false ? <th key={col.key} className={`th${col.stickyLeft ? ` sticky ${col.stickyLeft} z-20 bg-bg ${col.w ?? ''}` : ''}`}>{col.label}</th> : (<SortTh key={col.key} className={`${
                    col.stickyLeft ? ` sticky ${col.stickyLeft} z-20 bg-bg ${col.w ?? ''}` : ''
                  }${col.groupStart ? ' border-l border-rule' : ''}`} tip={col.title ?? col.desc} sortKey={col.key} state={{ key: sortKey, asc: sortAsc }} onSort={onSort}>{col.label}</SortTh>)
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={row.rosterId} className={`border-t border-line ${i % 2 ? 'bg-surface' : 'bg-bg'}${row.qualified === false ? ' opacity-50' : ''}`}>
                {cols.map(col => {
                  const val = row[col.key]
                  const bgColor = cellColor(col, val, row)
                  return (
                    <td
                      key={col.key}
                      className={`px-2 py-1.5 whitespace-nowrap${
                        col.stickyLeft ? ` sticky ${col.stickyLeft} z-10 ${i % 2 ? 'bg-surface' : 'bg-bg'} ${col.w ?? ''}` : ''
                      }${col.groupStart ? ' border-l border-rule' : ''}${col.stickyLeft && col.key !== 'rank' ? ' border-r border-line' : ''}`}
                      style={bgColor ? { backgroundColor: bgColor } : undefined}
                    >
                      {col.fmt ? col.fmt(val, i, row) : val ?? '—'}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length === 0 && (
        <div className="py-6 text-sm text-muted">
          <p className="text-ink font-semibold mb-1">No quarterbacks met the attempt minimum.</p>
          <p>
            {scope === 'week'
              ? 'A single-week board needs 10 pass attempts in the selected week. Try another week, or lower Min att.'
              : scope === 'alltime'
                ? 'The all-time board needs 250 career attempts, or 50 in the playoffs. Lower Min att to see everyone.'
                : 'A season board needs 10 attempts per team game played. Early in a season few quarterbacks clear it — lower Min att, or tick Show unqualified.'}
          </p>
        </div>
      )}
      <p className="text-xs text-muted mt-2">
        {LEADERBOARD_FOOTNOTE}
      </p>
    </>
  )
}

function MoverList({ title, rows, direction }) {
  return (
    <div>
      <h3 className="font-display font-bold uppercase text-lg mb-2">{title}</h3>
      {rows.length === 0 && (
        <p className="text-muted text-sm">
          No {direction === 'up' ? 'risers' : 'fallers'} over this window — nobody qualified moved {direction === 'up' ? 'up' : 'down'} the board. Widen "Compare with" to compare further back.
        </p>
      )}
      <div className="border-y border-rule divide-y divide-line">
        {rows.map(r => (
          <div key={r.rosterId} className="flex items-center gap-3 py-2 px-1">
            <span className={`num font-semibold w-12 ${direction === 'up' ? 'text-good' : 'text-bad'}`}>
              {direction === 'up' ? '▲' : '▼'}{Math.abs(r.rankChange)}
            </span>
            <TeamLogo abbr={r.teamAbbr} size={20} />
            <span className="font-semibold flex-1 truncate">{r.playerName}</span>
            <span className="num text-sm text-muted">#{r.rank}</span>
            <span className="num text-sm w-14 text-right">{n2(r.tanya)}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

export const QB_CAREER_HISTORY_NOTE = 'Career TANY/A rank, re-ranked after every week across all seasons. Early weeks are sparse until quarterbacks reach 250 career attempts.'
export const QB_SEASON_HISTORY_NOTE = 'Cumulative TANY/A rank through each week of the season.'
export const QB_HISTORY_FOCUS_NOTE = 'Tap or click quarterbacks to highlight them and pin them to the detail card. The rest fade back.'

const TOOLTIP_ROWS = 8

// With every qualified QB plotted, an all-series tooltip overflows the viewport. Show the
// highlighted ones when there are any, otherwise just the leaders at that week.
export function RankTooltip({ active, payload, label, named, focus }) {
  if (!active || !payload?.length) return null
  const byId = new Map(named.map(s => [s.rosterId, s]))
  const all = payload.filter(p => p.value != null)
  const picked = focus.size ? all.filter(p => focus.has(p.dataKey)) : all
  const shown = [...picked].sort((a, b) => a.value - b.value).slice(0, TOOLTIP_ROWS)
  const more = picked.length - shown.length
  if (!shown.length) return null
  return (
    <div className="bg-bg border border-rule rounded-[3px] px-2 py-1.5 text-xs shadow-sm whitespace-normal max-w-[min(20rem,calc(100vw-1rem))]">
      <div className="font-semibold mb-1">{label}</div>
      {shown.map(p => (
        <div key={p.dataKey} className="flex items-center gap-2 whitespace-nowrap leading-5">
          <span className="w-2 h-2 rounded-full shrink-0" style={{ background: p.stroke }} />
          <span className="flex-1">{byId.get(p.dataKey)?.label ?? p.dataKey}</span>
          <span className="num text-muted">#{p.value}</span>
        </div>
      ))}
      {more > 0 && <div className="text-muted mt-1">+{more} more · tap or click names to keep them in the detail card</div>}
    </div>
  )
}

function Movement({ data, loading, params }) {
  const [focus, setFocus] = useState(new Set())
  const [hover, setHover] = useState(null)
  if (loading) return <div className="text-muted">Loading…</div>
  if (!data) return null

  const basis = params.basis
  const series = data.series ?? []
  const points = [...new Map(series.flatMap(s => (s.ranks ?? []).map(p => [`${p.season}:${p.week}`, p]))).values()]
    .sort((a, b) => a.season - b.season || a.week - b.week)
  const chartData = points.map(p => {
    const point = { label: pointLabel(p.season, p.week, basis === 'alltime') }
    for (const s of series) {
      const hit = (s.ranks ?? []).find(q => q.season === p.season && q.week === p.week)
      if (hit) point[s.rosterId] = hit.rank
    }
    return point
  })
  const maxRank = Math.max(1, ...series.flatMap(s => (s.ranks ?? []).map(p => p.rank)))
  const named = chartNames(series)

  const qualifier = `${basis === 'alltime' ? 'All-time' : seasonLabel(params.season)} · ${stageLabel(params.stage)} · basis: ${basis} · window: ${WINDOWS.find(w => w.value === params.window)?.label} (${params.window})`
  const playerCols = [
    { label: 'QB', desc: 'Quarterback name.', text: r => r.playerName },
    { label: 'Team', desc: 'Team abbreviation.', text: r => r.teamAbbr, logo: r => r.teamAbbr },
  ]
  const rankCol = { label: 'Rank', desc: 'TANY/A rank at this point among qualified quarterbacks.', text: r => r.rank ?? '', value: r => r.rank, z: '0' }
  const tanyaCol = { label: 'TANY/A', desc: TANYA_TIP, text: r => n2(r.tanya), value: r => r.tanya, z: '0.00' }
  const moversSpec = {
    name: 'QB Movement', qualifier,
    context: [['up', data.risers], ['down', data.fallers]].filter(([, rows]) => !rows?.length).map(([direction]) => ({ kind: 'summary', text: `No ${direction === 'up' ? 'risers' : 'fallers'} over this window — nobody qualified moved ${direction === 'up' ? 'up' : 'down'} the board. Widen "Compare with" to compare further back.` })),
    description: 'Top risers followed by bottom fallers over the selected comparison window, one row per QB; only the top/bottom few are returned, not the full series.',
    rows: [...(data.risers ?? []).map(r => ({ ...r, direction: 'Riser' })), ...(data.fallers ?? []).map(r => ({ ...r, direction: 'Faller' }))],
    cols: [
      { label: 'Direction', desc: 'Riser for a rank gain or Faller for a rank loss.', text: r => r.direction },
      { label: 'Rank change', desc: 'Signed rank change over the comparison window; positive means a rise.', text: r => signedMove(r.rankChange), value: r => r.rankChange, z: '+0;-0;0', badges: moveBadges, image: { value: undefined, text: () => ' ' } },
      ...playerCols, rankCol, tanyaCol,
      badgeStatusColumn({ label: 'Rank movement', desc: 'Places gained or lost over the comparison window.', badges: moveBadges }),
    ],
    api: { path: '/qb/movement', params, note: 'risers followed by fallers from the response.' },
  }
  moversSpec.guide = moversSpec.cols.filter(col => col.label !== 'Rank movement')
  const historySpec = {
    name: 'QB rank history', qualifier,
    description: 'One row per player per point in the series exactly as charted, including rank and cumulative TANY/A; highlighting does not remove points.',
    rows: series.flatMap(s => (s.ranks ?? []).map(p => ({ ...p, playerName: s.playerName, teamAbbr: s.teamAbbr }))),
    cols: [
      ...playerCols,
      { label: 'Season', desc: 'Numeric zero-based season index; display season is index + 103.', text: r => r.season, value: r => r.season, z: '0' },
      { label: 'Week', desc: 'Week label as shown on the chart, including season for the all-time basis.', text: r => pointLabel(r.season, r.week, basis === 'alltime') },
      { label: 'Week index', desc: 'Numeric zero-based week index; playoffs begin at 18.', text: r => r.week, value: r => r.week, z: '0' },
      rankCol, tanyaCol,
    ],
    api: { path: '/qb/movement', params, note: 'Data is the series array in the response, flattened from series[].ranks; QB and Team come from playerName and teamAbbr on each series.' },
  }
  const toggle = id =>
    setFocus(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n })
  const emphasised = id => focus.has(id) || hover === id
  const anyEmphasis = focus.size > 0 || hover != null

  historySpec.context = [
    { kind: 'footnote', text: basis === 'alltime' ? QB_CAREER_HISTORY_NOTE : QB_SEASON_HISTORY_NOTE },
    { kind: 'legend', items: named.map((s, i) => ({ label: s.label, swatch: COLORS[i % COLORS.length], chip: true, bold: focus.has(s.rosterId) })) },
  ]
  historySpec.image = { draw: (ctx, width) => lineChartPanel(ctx, width, {
    series: named.map((s, i) => ({ name: s.label, color: COLORS[i % COLORS.length], points: chartData.map(p => p[s.rosterId]), curve: 'monotone', connectNulls: true, width: emphasised(s.rosterId) ? 3 : 1.5, alpha: anyEmphasis && !emphasised(s.rosterId) ? .12 : 1 })),
    xLabels: chartData.map(p => p.label), yDomain: [1, maxRank], reversed: true,
    allowDecimals: false,
  }) }

  return (
    <div className="space-y-8">
      {moversSpec.rows.length > 0 && <div className="flex justify-end"><ExportMenu spec={moversSpec} /></div>}
      <div className="grid sm:grid-cols-2 gap-6">
        <MoverList title="Risers" rows={data.risers ?? []} direction="up" />
        <MoverList title="Fallers" rows={data.fallers ?? []} direction="down" />
      </div>

      {series.length === 0 && <p className="text-muted">No rank history for this selection yet.</p>}
      {series.length > 0 && (
        <div>
          <div className="flex justify-end">{historySpec.rows.length > 0 && <ExportMenu spec={historySpec} />}</div>
          <h3 className="font-display font-bold uppercase text-lg mb-1">Rank by week</h3>
          <p className="text-xs text-muted mb-2">
            {basis === 'alltime'
              ? QB_CAREER_HISTORY_NOTE
              : QB_SEASON_HISTORY_NOTE}
          </p>
          <div className="flex items-center gap-3 mb-2 text-xs text-muted">
            <span>{QB_HISTORY_FOCUS_NOTE}</span>
            <button onClick={() => setFocus(new Set())} className="text-ink font-medium hover:text-accent">Clear</button>
          </div>
          <div className="flex flex-wrap gap-1 mb-4">
            {named.map((s, i) => (
              <button
                key={s.rosterId}
                onClick={() => toggle(s.rosterId)}
                onMouseEnter={() => setHover(s.rosterId)}
                onMouseLeave={() => setHover(null)}
                aria-pressed={focus.has(s.rosterId)}
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-xs border transition-colors ${
                  focus.has(s.rosterId) ? 'border-rule bg-surface font-semibold' : 'border-line text-muted hover:text-ink'
                }`}
              >
                <span className="w-2 h-2 rounded-full" style={{ background: COLORS[i % COLORS.length] }} />
                {s.label}
              </button>
            ))}
          </div>
          <ResponsiveContainer width="100%" height={420}>
            <LineChart data={chartData} margin={{ top: 5, right: 20, left: 0, bottom: 5 }}>
              <CartesianGrid strokeDasharray="2 4" stroke="rgb(var(--line))" />
              <XAxis dataKey="label" tick={{ fill: 'rgb(var(--muted))', fontSize: 11 }} stroke="rgb(var(--line))"
                     interval="preserveStartEnd" minTickGap={16} />
              <YAxis reversed domain={[1, maxRank]} allowDecimals={false} width={32}
                     tick={{ fill: 'rgb(var(--muted))', fontSize: 12 }} stroke="rgb(var(--line))" />
              <RTooltip content={<RankTooltip named={named} focus={focus} />} />
              {named.map((s, i) => (
                <Line
                  key={s.rosterId}
                  type="monotone"
                  dataKey={s.rosterId}
                  stroke={COLORS[i % COLORS.length]}
                  dot={false}
                  strokeWidth={emphasised(s.rosterId) ? 3 : 1.5}
                  strokeOpacity={anyEmphasis && !emphasised(s.rosterId) ? 0.12 : 1}
                  isAnimationActive={false}
                  connectNulls
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  )
}

export function leaderboardQualifier({ scope, season, week, stage, minAtt }) {
  const slice = scope === 'alltime' ? 'All seasons' : scope === 'week'
    ? `${seasonLabel(season)} · ${week != null ? weekOptionLabel(week) : '—'}` : seasonLabel(season)
  return `${slice} · ${stageLabel(stage)} · min ${attemptMinimum(scope, stage, minAtt)} · ranked by TANY/A`
}

export default function QbPage() {
  const [tab, setTab] = useState('leaderboard')
  const [seasons, setSeasons] = useState([])
  const [season, setSeason] = useState(null)
  const [weeks, setWeeks] = useState([])
  const [week, setWeek] = useState(null)
  const [scope, setScope] = useState('season')
  const [stage, setStage] = useState('regular')
  const [preset, setPreset] = useState('efficiency')
  const [minAtt, setMinAtt] = useState('')
  const [includeUnqualified, setIncludeUnqualified] = useState(false)
  const [leaderboard, setLeaderboard] = useState({ rows: [], params: {} })
  const [movement, setMovement] = useState(null)
  const [basis, setBasis] = useState('season')
  const [moverWindow, setMoverWindow] = useState(1)
  const [sortKey, setSortKey] = useState('tanya')
  const [sortAsc, setSortAsc] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  // All-time is one choice across both tabs; a leaderboard week view survives unless All-time was picked.
  const changeTab = next => {
    if (next === tab) return
    if (next === 'movement') setBasis(scope === 'alltime' ? 'alltime' : 'season')
    else setScope(s => basis === 'alltime' ? 'alltime' : s === 'alltime' ? 'season' : s)
    setTab(next)
  }

  useEffect(() => {
    getSeasons()
      .then(s => {
        setSeasons(s)
        if (s.length) setSeason(s[s.length - 1])
      })
      .catch(() => setError("Couldn't load seasons. Try again in a moment."))
  }, [])

  // The week list has to follow the stage, or picking Playoffs leaves only unreachable weeks.
  useEffect(() => {
    if (season == null) return
    const wanted = stage === 'playoffs' ? [2] : stage === 'both' ? [1, 2] : [1]
    Promise.all(wanted.map(s => getAvailableWeeks(season, s).catch(() => [])))
      .then(lists => {
        const w = [...new Set(lists.flat())].sort((a, b) => a - b)
        setWeeks(w)
        setWeek(prev => (prev != null && w.includes(prev) ? prev : w.length ? w[w.length - 1] : null))
      })
      .catch(() => setWeeks([]))
  }, [season, stage])

  useEffect(() => {
    if (tab !== 'leaderboard') return
    if (scope !== 'alltime' && season == null) return
    if (scope === 'week' && week == null) {
      setLoading(false)
      setLeaderboard(l => (l.rows.length ? { rows: [], params: {} } : l))
      return
    }
    setLoading(true)
    setError(null)
    let current = true
    const params = {
      scope,
      ...(scope !== 'alltime' ? { season } : {}),
      ...(scope === 'week' ? { week } : {}),
      stage,
      ...(minAtt !== '' ? { minAtt: Number(minAtt) } : {}),
      includeUnqualified,
    }
    getQbLeaderboard(params)
      .then(rows => { if (current) setLeaderboard({ rows, params }) })
      .catch(() => { if (current) setError("Couldn't load QB stats. Try again in a moment.") })
      .finally(() => { if (current) setLoading(false) })
    return () => { current = false }
  }, [tab, scope, season, week, stage, minAtt, includeUnqualified])

  useEffect(() => {
    if (tab !== 'movement') return
    if (basis === 'season' && season == null) return
    setLoading(true)
    setError(null)
    let current = true
    const params = { ...(season != null ? { season } : {}), stage, basis, window: moverWindow }
    getQbMovement(params)
      .then(data => { if (current) setMovement({ data, params }) })
      .catch(() => { if (current) setError("Couldn't load movement. Try again in a moment.") })
      .finally(() => { if (current) setLoading(false) })
    return () => { current = false }
  }, [tab, season, stage, basis, moverWindow])

  const handleSort = key => {
    if (key === sortKey) setSortAsc(a => !a)
    else { setSortKey(key); setSortAsc(false) }
  }

  const sorted = [...leaderboard.rows].sort((a, b) => {
    const av = a[sortKey]
    const bv = b[sortKey]
    if (av == null) return 1
    if (bv == null) return -1
    return sortAsc ? (av > bv ? 1 : -1) : (av < bv ? 1 : -1)
  })

  return (
    <div>
      <PageHeader
        title="Quarterbacks"
        qualifier={tab === 'leaderboard'
          ? leaderboardQualifier({ scope, season, week, stage, minAtt })
          : `${basis === 'alltime' ? 'All seasons' : seasonLabel(season)} · ${stageLabel(stage)} · rank movement`}
        takeaway={TAKEAWAY}
      >
        {tab === 'leaderboard' ? (
          <>
            <div className="flex border border-line rounded overflow-hidden">
              {SCOPES.map(s => (
                <button
                  key={s.value}
                  onClick={() => setScope(s.value)}
                  className={`px-2 py-1 text-xs font-medium ${scope === s.value ? 'bg-ink text-bg' : 'text-muted hover:text-ink'}`}
                >
                  {s.label}
                </button>
              ))}
            </div>

            {scope !== 'alltime' && (
              <select className="field" value={season ?? ''} onChange={e => setSeason(Number(e.target.value))}>
                {seasons.map(s => <option key={s} value={s}>Season {seasonNumber(s)}</option>)}
              </select>
            )}

            {scope === 'week' && (
              <select className="field" value={week ?? ''} onChange={e => setWeek(Number(e.target.value))}>
                {weeks.map(w => <option key={w} value={w}>{weekOptionLabel(w)}</option>)}
              </select>
            )}
          </>
        ) : (
          <>
            <div className="flex border border-line rounded overflow-hidden">
              {BASES.map(b => (
                <button
                  key={b.value}
                  onClick={() => setBasis(b.value)}
                  className={`px-2 py-1 text-xs font-medium ${basis === b.value ? 'bg-ink text-bg' : 'text-muted hover:text-ink'}`}
                >
                  {b.label}
                </button>
              ))}
            </div>

            {basis === 'season' && (
              <select className="field" value={season ?? ''} onChange={e => setSeason(Number(e.target.value))}>
                {seasons.map(s => <option key={s} value={s}>Season {seasonNumber(s)}</option>)}
              </select>
            )}

            <div className="flex items-center gap-2 text-sm"><label className="text-muted" htmlFor="qb-window">Compare with</label><InfoTip label="Compare with details" text="How far back the risers and fallers compare. It does not change the chart, which always plots every week available.">
                ⓘ
              </InfoTip><select id="qb-window" className="field" value={moverWindow} onChange={e => setMoverWindow(Number(e.target.value))}>
                {WINDOWS.map(w => <option key={w.value} value={w.value}>{w.label}</option>)}
              </select>
            </div>
          </>
        )}

        <div className="flex border border-line rounded overflow-hidden">
          {STAGES.map(s => (
            <button
              key={s.value}
              onClick={() => setStage(s.value)}
              className={`px-2 py-1 text-xs font-medium ${stage === s.value ? 'bg-ink text-bg' : 'text-muted hover:text-ink'}`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </PageHeader>

      <Tabs
        tabs={[{ value: 'leaderboard', label: 'Leaderboard' }, { value: 'movement', label: 'Movement' }]}
        value={tab}
        onChange={changeTab}
      />

      {tab === 'leaderboard' && (
        <div className="flex items-center gap-4 flex-wrap mb-4">
          <div className="flex border border-line rounded overflow-hidden">
            {PRESETS.map(p => (
              <button
                key={p.value}
                onClick={() => setPreset(p.value)}
                className={`px-2 py-1 text-xs font-medium ${preset === p.value ? 'bg-ink text-bg' : 'text-muted hover:text-ink'}`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 text-sm"><label className="text-muted" htmlFor="qb-min-att">Min att</label><InfoTip label="Min att details" text="Minimum pass attempts to qualify. Leave blank for the default for this scope.">
              ⓘ
            </InfoTip><input id="qb-min-att"
              type="number"
              min="0"
              value={minAtt}
              onChange={e => setMinAtt(e.target.value)}
              placeholder="default"
              className="field w-24"
            />
          </div>

          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={includeUnqualified}
              onChange={e => setIncludeUnqualified(e.target.checked)}
              className="accent-accent"
            />
            <span>Show unqualified (below the attempt minimum)</span>
          </label>
        </div>
      )}

      {error && <div className="text-bad mb-4">{error}</div>}
      {loading && <div className="text-muted">Loading…</div>}

      {!loading && !error && tab === 'leaderboard' && (
        <Leaderboard
          rows={sorted}
          preset={preset}
          sortKey={sortKey}
          sortAsc={sortAsc}
          onSort={handleSort}
          params={leaderboard.params}
          scope={scope}
        />
      )}

      {!loading && !error && tab === 'movement' && <Movement data={movement?.data} params={movement?.params} loading={false} />}
    </div>
  )
}
