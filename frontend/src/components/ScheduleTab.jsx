import { useState } from 'react'
import { Link } from 'react-router-dom'
import ExportMenu from './ExportMenu'
import ScheduleChart from './ScheduleChart'
import { drawChartPlot } from '../utils/chartImage'
import { detailText, scheduleCaption, scheduleChartImage, scheduleTeams } from '../utils/schedule'
import { seasonLabel } from '../utils/seasons'

const pct = v => (v * 100).toFixed(1) + '%'

function scheduleSpec({ teams, rows, season, prefix, source, picked, omitted, caption }) {
  const chart = scheduleChartImage(teams, picked?.id, { logoSize: 36, fadedSize: 36 })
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
  const caption = scheduleCaption(`Opponent strength comes from ${source}`)
  const spec = scheduleSpec({ teams, rows, season, prefix, source, picked, omitted, caption })

  return (
    <div>
      <h2 className="font-display font-bold uppercase text-2xl mb-2">Who has the toughest road ahead?</h2>
      <div className="flex justify-end mb-2"><ExportMenu spec={spec} /></div>
      {picked && (
        <div className="text-sm mb-2 border-l-2 border-accent pl-2">
          <p className="num">{detailText(picked)}</p>
          <Link to={`/teams/${picked.abbr}`} className="font-semibold text-accent hover:underline">View team →</Link>
        </div>
      )}
      {omitted && <p className="text-sm text-muted mb-2">{omitted}</p>}
      <ScheduleChart teams={teams} highlightId={picked?.id} hideTipId={picked?.id} caption={caption}
        onPick={id => setPickedId(current => (current === id ? null : id))}
        label="Scatter of the strength of each team's schedule so far against the strength of its remaining schedule, one team logo per point, in four corners split at 50%." />
    </div>
  )
}
