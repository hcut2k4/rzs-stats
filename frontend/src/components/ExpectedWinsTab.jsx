import ExportMenu from './ExportMenu'
import { TeamLogo } from './TeamLogo'
import { Axis, ChartHeader, Grid, chartContext } from './WinExpectancyChart'
import { comparison, delta, seasonTotals, useWinExpectancy } from '../utils/winExpectancy'
import { seasonImage } from '../utils/winExpectancyImage'
import { teamColorVars } from '../utils/teamProfile'
import { seasonLabel } from '../utils/seasons'
import { PGWE_TIP } from '../utils/siteCopy'

const axis = 'Actual Wins — Expected Wins'
const cols = [
  { label: 'Rank', desc: 'Largest difference first.', value: (_, i) => i + 1, z: '0' },
  { label: 'Team', desc: 'Team abbreviation.', text: r => r.team.abbrName },
  { label: 'Games counted', desc: 'Completed regular-season games with usable stats for this team.', value: r => r.games, z: '0' },
  { label: 'Actual wins', desc: 'Wins plus half a win per tie in those games.', value: r => r.actual, z: '0.0' },
  { label: 'Expected wins', desc: 'Sum of replay win chances for those same games.', value: r => r.expected, z: '0.00' },
  { label: 'Difference', desc: 'Actual minus expected wins. Positive means more wins than the stats suggest.', value: r => r.difference, z: '+0.00;-0.00;0.00' },
]

export default function ExpectedWinsTab({ season, teams }) {
  const { data, error } = useWinExpectancy(season, 'regular')
  if (error) return <p className="text-bad">Couldn’t load win expectancy.</p>
  if (!data) return <p className="text-muted">Loading…</p>
  const { counted, note, rows } = seasonTotals(data.games, teams)
  if (!counted.length) return <p className="text-muted">No regular-season games with usable stats. {note}</p>
  const first = counted[0].weekIndex + 1
  const last = counted.at(-1).weekIndex + 1
  const weeks = first === last ? `Week ${first}` : `Weeks ${first}–${last}`
  const limit = Math.ceil(Math.max(1, ...rows.map(r => Math.abs(r.difference))))
  const ticks = [-limit, -limit / 2, 0, limit / 2, limit]
  const spec = {
    name: 'Actual Wins vs. Expected Wins',
    qualifier: `PGWE (Post-Game Win Expectancy) · ${seasonLabel(season)} · ${weeks}`,
    description: `Regular season only. Expected wins add up each team's PGWE. ${PGWE_TIP}`,
    context: chartContext(`${counted.length} regular-season ${counted.length === 1 ? 'game' : 'games'} counted. Parentheses show actual vs. expected wins.`, note),
    rows, cols,
    image: seasonImage(rows, ticks, axis, limit),
    api: {
      path: '/win-expectancy', params: data.params,
      note: 'Exclude games with null homeWinProbability from both totals. Include simulated games and teams with no counted games from /standings for the same season.',
      fields: {
        Team: 'homeTeam.abbrName or awayTeam.abbrName', 'Games counted': 'Count usable games per team.',
        'Actual wins': 'Compare homeScore and awayScore. A tie counts half.',
        'Expected wins': 'Sum homeWinProbability at home and 1 minus homeWinProbability away.',
        Difference: 'Actual wins minus expected wins.', Rank: 'Descending difference.',
      },
    },
  }
  return <section>
    <ChartHeader spec={spec}><ExportMenu spec={spec} /></ChartHeader>
    <div className="flex justify-end"><b className="border border-good text-[rgb(var(--corner-green))] bg-good/10 text-xs px-2 py-1">OVER-PERFORMING</b></div>
    <ol className="num text-[11px] sm:text-sm">
      {rows.map((r, i) => {
        const positive = r.difference >= 0
        const width = `${50 * Math.abs(r.difference) / limit}%`
        return <li key={r.team.abbrName} className="flex items-center h-9">
          <span className="w-5 sm:w-8 text-muted">{i + 1}</span>
          <b className="w-7 sm:w-12">{r.team.abbrName}</b>
          <div className="flex-1 relative h-full mx-[70px] sm:mx-24">
            <Grid ticks={ticks} />
            <div className={`team-scope absolute top-2 h-5 ${positive ? 'left-1/2' : 'right-1/2'}`}
              style={{ ...teamColorVars(r.team.primaryColor), width, backgroundColor: 'var(--team-c, rgb(var(--accent)))' }}>
              <b className={`absolute flex items-center gap-1 px-1 whitespace-nowrap top-1/2 -translate-y-1/2 ${positive ? 'left-full' : 'right-full flex-row-reverse'}`}>
                <TeamLogo abbr={r.team.abbrName} size={22} />
                {delta(r.difference)}
              </b>
            </div>
            <span className={`absolute top-1/2 -translate-y-1/2 px-2 whitespace-nowrap text-muted ${positive ? 'right-1/2' : 'left-1/2'}`}>{comparison(r)}</span>
          </div>
        </li>
      })}
    </ol>
    <div className="ml-[118px] mr-[70px] sm:ml-44 sm:mr-24"><Axis ticks={ticks} label={axis} /></div>
    <b className="inline-block border border-[rgb(var(--corner-red))] text-[rgb(var(--corner-red))] bg-bad/10 text-xs px-2 py-1">UNDER-PERFORMING</b>
  </section>
}
