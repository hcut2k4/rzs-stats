import { ordinal, rankIn, recordText } from './teamProfile'

export const AVERAGE_OPPONENT = 0.5

// rgb mirrors the light --corner-* tokens in index.css, for the canvas export.
export const CORNERS = [
  { tone: 'amber', rgb: '180 83 9', right: false, bottom: false, label: 'The hard part is still ahead', lines: ['The hard part', 'is still ahead'] },
  { tone: 'red', rgb: '185 28 28', right: true, bottom: false, label: 'No easy road all season', lines: ['No easy road', 'all season'] },
  { tone: 'green', rgb: '21 128 61', right: false, bottom: true, label: 'Smooth sailing all season', lines: ['Smooth sailing', 'all season'] },
  { tone: 'blue', rgb: '29 78 216', right: true, bottom: true, label: 'The hard part is over', lines: ['The hard part', 'is over'] },
]

export const cornerFor = (played, left) => CORNERS.find(c => c.right === played >= AVERAGE_OPPONENT && c.bottom === left < AVERAGE_OPPONENT)

export function scheduleScale(values) {
  const half = Math.max(0.05, ...values.map(v => Math.abs(v - AVERAGE_OPPONENT) * 1.1))
  const steps = s => Math.floor(half / s + 1e-9)
  const step = [0.05, 0.1].find(s => 2 * steps(s) <= 10) ?? 0.2
  const n = steps(step)
  return {
    domain: [AVERAGE_OPPONENT - half, AVERAGE_OPPONENT + half],
    ticks: Array.from({ length: 2 * n + 1 }, (_, i) => Math.round((AVERAGE_OPPONENT + (i - n) * step) * 100) / 100),
  }
}

const same = change => Math.abs(change) < 1e-9
const points = change => (Math.abs(change) < 0.0005 ? 'under 0.1' : (Math.abs(change) * 100).toFixed(1))

export const changeText = change => (same(change) ? 'no change ahead' : `${points(change)} percentage points ${change > 0 ? 'tougher' : 'easier'} ahead`)

// Each measure is ranked over every team that has it, as team pages do, even if the team cannot be plotted.
export function scheduleTeams(rows, prefix) {
  const playedKey = `oppPyPat${prefix}`
  const leftKey = `oppPyPatRemaining${prefix}`
  const played = rows.map(r => r[playedKey])
  const left = rows.map(r => r[leftKey])
  const hardest = ({ rank, of }) => `${ordinal(rank)} hardest of ${of}`
  return rows
    .filter(r => r[playedKey] != null && r[leftKey] != null)
    .map(r => {
      const playedRank = rankIn(r[playedKey], played)
      const leftRank = rankIn(r[leftKey], left)
      return {
        id: r.teamId, abbr: r.abbrName, name: `${r.cityName} ${r.displayName}`, record: recordText(r),
        x: r[playedKey], y: r[leftKey], change: r[leftKey] - r[playedKey], corner: cornerFor(r[playedKey], r[leftKey]),
        playedRank: playedRank.rank, playedRankText: hardest(playedRank),
        leftRank: leftRank.rank, leftRankText: hardest(leftRank),
      }
    })
    .sort((a, b) => b.y - a.y || a.name.localeCompare(b.name))
}

export const EASIER = '← Easier'
export const TOUGHER = 'Tougher'
export const axisPct = v => `${Math.round(v * 100)}%`
const pct = v => (v * 100).toFixed(1) + '%'

export const detailText = t => `${t.name} (${t.record}): played ${pct(t.x)} (${t.playedRankText}), left ${pct(t.y)} (${t.leftRankText}), ${changeText(t.change)}.`

// Team pages show the record and remaining figure already, so this only adds the schedule so far and the gap.
export const soFarText = t => `Schedule so far: ${pct(t.x)} (${t.playedRankText}), ${same(t.change) ? 'the same as' : `${points(t.change)} points ${t.change > 0 ? 'easier' : 'tougher'} than`} what's left.`

export const scheduleCaption = prefix => `Dashed lines mark an average opponent (50%). Based on ${prefix === 'Curr' ? 'this' : 'last'} season's results.`

// The image's version of ScheduleChart, as options for drawChartPlot.
export function scheduleChartImage(teams, focus, sizes) {
  const xScale = scheduleScale(teams.map(t => t.x))
  const yScale = scheduleScale(teams.map(t => t.y))
  return {
    points: teams, league: AVERAGE_OPPONENT, xScale, yScale: { ...yScale, domain: [yScale.domain[1], yScale.domain[0]] },
    focus, ...sizes, xTitle: 'SoS Played', yTitle: 'SoS Left', tickFormat: axisPct,
    corners: CORNERS.map(c => ({ ...c, color: `rgb(${c.rgb})`, fill: `rgb(${c.rgb} / 0.1)` })),
    ends: [{ text: `${EASIER} schedule`, color: `rgb(${CORNERS[2].rgb})` }, { text: `${TOUGHER} schedule →`, color: `rgb(${CORNERS[1].rgb})` }],
  }
}
