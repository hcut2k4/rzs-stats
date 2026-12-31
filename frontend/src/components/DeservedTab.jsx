import { Fragment, useState } from 'react'
import ExportMenu from './ExportMenu'
import { TeamLogo } from './TeamLogo'
import { Axis, ChartHeader, Grid, chartContext } from './WinExpectancyChart'
import { countedGames, percent, useWinExpectancy, weeklyRows } from '../utils/winExpectancy'
import { weeklyImage } from '../utils/winExpectancyImage'
import { weekName } from '../utils/playoffRounds'
import { seasonLabel } from '../utils/seasons'
import { PGWE_TIP } from '../utils/siteCopy'

const ticks = ['100%', '75%', '50%', '25%', '0%', '25%', '50%', '75%', '100%']
const axis = 'Post-Game Win Probability'
const upsetLabel = 'PGWE UNDERDOG WON THE GAME'
const url = g => `https://neonsportz.com/leagues/RZS/games/${g.nsPk ?? g.gameId}`
const metrics = [
  { key: 'firstDownRate', label: 'First-down rate', desc: 'Share of sets of downs that earned a first down.', format: percent, z: '0.0%' },
  { key: 'yardsPerSeries', label: 'Yards per set of downs', desc: 'Average yards gained per set of downs.', format: v => v.toFixed(2), z: '0.00' },
  { key: 'turnovers', label: 'Turnovers', desc: 'Times the team gave the ball away. Fewer is better.', format: String, z: '0' },
]
const cols = [
  { label: 'Away', desc: 'Visiting team.', text: g => g.awayTeam.abbrName },
  { label: 'Home', desc: 'Home team.', text: g => g.homeTeam.abbrName },
  { label: 'Away score', desc: 'Points scored by the visitors.', value: g => g.awayScore, z: '0' },
  { label: 'Home score', desc: 'Points scored by the home team.', value: g => g.homeScore, z: '0' },
  { label: 'Winner', desc: 'Actual winner or Tie. Scores are always away first.', text: g => g.winner },
  { label: 'Away win chance', desc: 'Visiting team’s estimated chance in a replay.', value: g => 1 - g.homeWinProbability, z: '0.0%' },
  { label: 'Home win chance', desc: 'Home team’s estimated chance in a replay.', value: g => g.homeWinProbability, z: '0.0%' },
  { label: 'Deserved winner', desc: 'Higher replay chance, or Even at 50%.', text: g => g.probability === 0.5 ? 'Even' : (g.probability > 0.5 ? g.right : g.left).abbrName },
  { label: 'Upset?', desc: 'Yes if the winner had less than a 50% chance.', text: g => g.upset ? 'Yes' : 'No' },
  { label: 'SIM', desc: 'SIM means Madden simulated the game.', text: g => g.simulated ? 'SIM' : 'No' },
  ...['Away', 'Home'].flatMap(side => [
    ...metrics, { key: 'series', label: 'Sets of downs', desc: 'Number of sets of downs on offense.', z: '0' },
  ].map(m => ({ label: `${side} ${m.label.toLowerCase()}`, desc: m.desc, value: g => g[side.toLowerCase()][m.key], z: m.z }))),
  { label: 'NeonSportz URL', desc: 'Link to the game recap.', text: url },
]

const PHRASES = {
  firstDownRate: (a, b) => `earned first downs on ${a} of their sets of downs to ${b}`,
  yardsPerSeries: (a, b) => `gained ${a} yards per set of downs to ${b}`,
  turnovers: (a, b) => `turned it over ${a} ${a === '1' ? 'time' : 'times'} to ${b}`,
}

function detail(g) {
  const away = g.awayTeam.abbrName
  const home = g.homeTeam.abbrName
  const heading = `${away} ${percent(1 - g.homeWinProbability)} · ${g.score} · ${home} ${percent(g.homeWinProbability)}${g.simulated ? ' · SIM' : ''}`
  const stats = metrics.map(({ key, label, format }) => {
    const a = g.away[key]
    const h = g.home[key]
    const better = (a - h) * (key === 'turnovers' ? -1 : 1)
    return { key, label, away: format(a), home: format(h), better }
  })
  const favorite = g.probability > 0.5 ? g.right : g.left
  const underdog = favorite === g.right ? g.left : g.right
  const favoriteIsAway = favorite.abbrName === g.awayTeam.abbrName
  const edge = ({ better }) => better !== 0 && (better > 0) === favoriteIsAway
  const side = (stat, mine) => favoriteIsAway === mine ? stat.away : stat.home
  const phrase = (stat, mine) => PHRASES[stat.key](side(stat, mine), side(stat, !mine))
  const join = list => list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list[0]
  const ahead = stats.filter(edge).map(s => phrase(s, true))
  const behind = stats.filter(s => s.better !== 0 && !edge(s)).map(s => phrase(s, false))
  const sentence = g.probability === 0.5 ? 'The two teams played evenly, so a replay would be a toss-up.'
    : `The ${favorite.displayName} ${join(ahead)}${behind.length ? `, though the ${underdog.displayName} ${join(behind)}` : ''}, so a replay would go to the ${favorite.displayName} about ${percent(Math.max(g.probability, 1 - g.probability))} of the time.`
  return { heading, stats, sentence }
}

function GameDetail({ game, selected }) {
  return <div className="bg-surface border-l-2 border-accent p-3 text-sm">
    <h3 className="max-w-md text-center font-bold num">{selected.heading}</h3>
    <div className="max-w-md my-2 num font-normal" role="group" aria-label="Game stats">
      {selected.stats.map(({ label, away, home, better }) => (
        <div key={label} className="grid grid-cols-[1fr_2fr_1fr] items-center text-center border-t border-line py-1">
          <b>{better > 0 && <span className="text-good">✓ </span>}{away}</b>
          <div className="text-muted">{label}</div>
          <b>{home}{better < 0 && <span className="text-good"> ✓</span>}</b>
        </div>
      ))}
    </div>
    <p className="font-normal">{selected.sentence}</p>
    <a className="text-accent hover:underline" href={url(game)} target="_blank" rel="noopener noreferrer">View game on NeonSportz →</a>
  </div>
}

function End({ team, chance, right }) {
  return <span className={`absolute top-1/2 -translate-y-1/2 flex items-center gap-0.5 sm:gap-1 px-1 text-ink whitespace-nowrap ${right ? 'left-full flex-row-reverse' : 'right-full'}`}>
    <TeamLogo abbr={team.abbrName} size={24} />
    <span>{percent(chance)}</span>
  </span>
}

export default function DeservedTab({ season, stage, weekIndex }) {
  const [picked, setPicked] = useState(null)
  const { data, error } = useWinExpectancy(season, stage)
  if (error) return <p className="text-bad">Couldn’t load win expectancy.</p>
  if (!data) return <p className="text-muted">Loading…</p>
  const { counted, note } = countedGames(data.games.filter(g => g.weekIndex === weekIndex))
  if (!counted.length) return <p className="text-muted">No games with usable stats this week. {note}</p>
  const rows = weeklyRows(counted)
  const game = rows.find(g => g.gameId === picked)
  const selected = game && detail(game)
  const spec = {
    name: `Post-Game Win Expectancy, ${weekName(weekIndex)}`,
    qualifier: `${seasonLabel(season)} · Actual winner on the right (home for ties) · Scores in away-home order`,
    description: `One row per completed game. Post-Game Win Expectancy (PGWE) uses three inputs. ${PGWE_TIP}`,
    context: chartContext(note),
    rows, cols,
    guide: [...cols.slice(0, 10), ...metrics],
    image: weeklyImage(rows, ticks, axis, upsetLabel, selected),
    api: {
      path: '/win-expectancy', params: data.params,
      note: `Filter games to weekIndex ${weekIndex} and non-null homeWinProbability. Ties put home on the right.`,
      fields: {
        Teams: 'awayTeam.abbrName and homeTeam.abbrName', Winner: 'Compare awayScore and homeScore.',
        Chances: 'homeWinProbability for home, 1 minus that for away. Higher chance is the deserved winner.',
        'Upset?': 'Winner chance below 0.5.', SIM: 'simulated', 'NeonSportz URL': 'Game link using nsPk.',
        Stats: 'away and home each contain firstDownRate, yardsPerSeries, turnovers and series (sets of downs).',
      },
    },
  }
  if (selected) spec.context.push({ kind: 'footnote', text: selected.sentence })
  return <section>
    <ChartHeader spec={spec}><ExportMenu spec={spec} /></ChartHeader>
    <div className="text-xs text-muted mb-2">Select a game to compare stats.</div>
    <div className="num text-[11px] sm:text-sm font-semibold max-sm:[&_img]:!w-5 max-sm:[&_img]:!h-5">
      {rows.map((g, i) => <Fragment key={g.gameId}>
        {g.upset && !rows[i - 1]?.upset && <div className="text-center border-t border-dashed border-accent bg-accent/10 py-1 text-xs text-accent">{upsetLabel}</div>}
        <button aria-expanded={game === g} onClick={() => setPicked(game === g ? null : g.gameId)}
          aria-label={`${g.matchup} ${g.score}${g.simulated ? ' SIM' : ''}, ${g.left.abbrName} ${percent(1 - g.probability)}, ${g.right.abbrName} ${percent(g.probability)}`}
          className={`block w-full relative hover:bg-accent/15 aria-expanded:bg-accent/15 ${g.upset ? 'bg-accent/10' : ''}`}>
          <span className="flex items-center gap-1 sm:absolute sm:inset-y-0">
            <span>{g.matchup}</span>{g.simulated && <span className="border border-line rounded px-1 text-[10px] text-muted">SIM</span>}
          </span>
          <span className="relative block h-10 mx-[68px] sm:ml-56 sm:mr-24">
            <Grid ticks={ticks} />
            <span className="absolute top-2 h-6 w-1/2 rounded-sm flex items-center justify-center text-slate-950"
              style={{ left: `${50 * g.probability}%`, backgroundColor: g.color }}>
              <End team={g.left} chance={1 - g.probability} />
              <span>{g.score}</span>
              <End team={g.right} chance={g.probability} right />
            </span>
          </span>
        </button>
        {game === g && <GameDetail game={game} selected={selected} />}
      </Fragment>)}
    </div>
    <div className="mx-[68px] sm:ml-56 sm:mr-24"><Axis ticks={ticks} label={axis} /></div>
  </section>
}
