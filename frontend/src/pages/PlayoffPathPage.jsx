import PlayoffError from '../components/playoffs/PlayoffError'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { getPlayoffClinch, getPlayoffLeverage, getPlayoffOddsHistory, getPlayoffPath, getPlayoffPicture, getPlayoffRemaining } from '../api/client'
import { usePlayoffLoad } from '../utils/usePlayoffLoad'
import { formatOdds, GOALS, probShade, chanceShade, swingShade } from '../utils/playoffOdds'
import { pathScenario } from '../utils/playoffScenario'
import { hasTeam, opponentOf, ownGameLeft, ownResult, scenarioBlocks, winningResults } from '../utils/pathScenarios'
import { aPct, finishRows, gamesLeftLine, goalStatus, helpfulGames, lockedSeed, pathStory, rootGames, seedRows, spoilerLine, standingLine, standingOf } from '../utils/pathStory'
import { shortWeekName, weekName } from '../utils/playoffRounds'
import { recordText } from '../utils/teamProfile'
import { seasonLabel } from '../utils/seasons'
import PageHeader from '../components/PageHeader'
import ExportMenu from '../components/ExportMenu'
import PlayoffDataTable from '../components/team/PlayoffDataTable'
import { TeamLogo } from '../components/TeamLogo'

const GOAL_TEXT = { playoffs: 'Make the playoffs', division: 'Win the division', oneSeed: 'Get the No. 1 seed' }
const GOAL_CHANCE = { playoffs: 'playoff chance', division: 'chance of winning the division', oneSeed: 'chance of the No. 1 seed' }
const NO_TIES = 'This assumes none of the remaining games ends in a tie.'

const Heading = ({ children }) => <h2 className="font-display font-bold uppercase text-xl leading-none mb-2">{children}</h2>
const pathSpec = (data, title, { rows, cols, notes = [] }) => ({
  name: `${data.team.displayName} — ${title}`, qualifier: `${seasonLabel(data.season)} · ${recordText(data)}`, description: title, rows, cols, notes, context: notes.map(text => ({ kind: 'footnote', text })),
  api: { path: `/playoffs/path/${data.team.abbrName}`, params: { season: data.season, rules: data.rules }, fields: Object.fromEntries(cols.map(c => [c.label, c.desc])) },
})
function PathTable({ title, lead, note, rows, cols, data }) {
  return <section aria-label={title}><Heading>{title}</Heading>{lead && <p>{lead}</p>}{note && <p className="text-sm text-muted my-1">{note}</p>}<PlayoffDataTable title={title} spec={pathSpec(data, title, { rows, cols, notes: [lead, note].filter(Boolean) })} /></section>
}

const settledText = { in: 'Clinched', out: 'Out' }
const chanceText = r => r.state === 'open' ? formatOdds(r.now) : settledText[r.state]
const chanceValue = r => r.state === 'in' ? 1 : r.state === 'out' ? 0 : r.now
const storyCols = [
  { label: 'Goal', desc: 'What the team is playing for.', text: r => r.goal },
  { label: 'Chance', desc: 'Clinched or Out when settled, otherwise how often it happens in simulations; current and markers.', text: chanceText, keepText: true, value: r => r.state === 'open' ? r.now : null, z: '0%', sort: chanceValue, color: r => chanceShade(chanceValue(r)) },
]
function Story({ data, story }) {
  const rows = GOALS.map(g => ({ goal: GOAL_TEXT[g.value], now: data.current[g.value], ...story.states[g.value] }))
  const over = data.simulations === 0
  const spec = pathSpec(data, 'Where they stand', { rows, cols: storyCols, notes: [story.title, ...story.lines, ...(story.noTies ? [NO_TIES] : [])] })
  return <section aria-label="Where they stand">
    <h2 className="font-display font-bold uppercase text-2xl sm:text-3xl leading-none mb-3">{story.title}</h2>
    <p className="text-lg leading-relaxed">{story.lines.map((line, i) => <span key={i} data-line>{i > 0 && ' '}{line}</span>)}</p>
    {story.noTies && <p className="text-sm text-muted mt-1">{NO_TIES}</p>}
    {over ? <Link className="inline-block mt-2 text-accent hover:underline" to={`/playoffs?season=${data.season}`}>See the playoff bracket →</Link>
      : story.states.playoffs.state !== 'out' && <>
        <dl className="grid grid-cols-3 gap-px border border-line bg-line mt-4">{rows.map(r => <div key={r.goal} className="bg-bg p-3 flex flex-col-reverse justify-end" style={{ backgroundImage: `linear-gradient(${chanceShade(chanceValue(r)) ?? 'transparent'}, ${chanceShade(chanceValue(r)) ?? 'transparent'})` }}><dt className="text-xs sm:text-sm text-muted">{r.goal}</dt><dd className="font-display font-bold text-2xl num">{chanceText(r)}</dd></div>)}</dl>
        <div className="flex justify-end mt-2"><ExportMenu spec={spec} /></div>
      </>}
  </section>
}

const scenarioCols = [
  { label: 'Goal', desc: 'What the team is playing for.', text: r => r.goal },
  { label: 'What it takes', desc: 'What the results do; from scenarios.goals[].clinchedBy and eliminatedBy.', text: r => r.text },
  { label: 'Results', desc: 'One result, or one combination of results, per row.', text: r => r.result },
]
function FinalWeek({ data, blocks }) {
  const title = 'What has to happen'
  const spec = pathSpec(data, title, { cols: scenarioCols, notes: [NO_TIES], rows: blocks.flatMap(b => b.lines.flatMap(({ text, items }) => (items ?? ['']).map(result => ({ goal: b.heading, text, result })))) })
  return <section aria-label={title}>
    <div className="flex items-center justify-between flex-wrap gap-2 mb-1"><Heading>{title}</Heading><ExportMenu spec={spec} /></div>
    <div className="space-y-4">{blocks.map(b => <div key={b.value} className="border-l-4 border-accent pl-3">
      <h3 className="font-semibold mb-1">{b.heading}</h3>
      {b.lines.map(({ text, items }) => <div key={text} className="mt-1"><p>{text}</p>{items && <ul className="list-disc pl-5 mt-1 space-y-0.5">{items.map(item => <li key={item}>{item}</li>)}</ul>}</div>)}
    </div>)}</div>
  </section>
}

const goalCol = key => ({ label: GOALS.find(g => g.value === key).label, desc: `${GOAL_TEXT[key]}: how often it happens from here; ${key}.`, text: r => formatOdds(r[key], r.proven?.[key]), value: r => r[key], z: '0%', color: r => (key === 'playoffs' ? probShade : chanceShade)(r[key]) })
const gameCols = keys => [{ label: 'Result', desc: 'Result of this team’s game; nextGame, winOut and winsNeeded.', text: r => r.result }, ...keys.map(goalCol)]
const finishCols = keys => [
  { label: 'Finish', desc: 'Final regular-season record; winsNeeded[].record.', text: r => r.finish, sort: r => r.finalWins },
  { label: 'From here', desc: 'Record over the games left.', text: r => r.from, sort: r => r.finalWins },
  { label: 'How likely', desc: 'How often the team finishes this way in simulations; winsNeeded[].chance.', text: r => formatOdds(r.chance), value: r => r.chance, z: '0%', color: r => chanceShade(r.chance) },
  ...keys.map(goalCol),
]
const rootCols = source => [
  { label: 'Game', desc: 'Away team at home team.', text: r => `${r.away.abbrName} @ ${r.home.abbrName}`, logos: r => [r.away.abbrName, r.home.abbrName], render: r => <span className="inline-flex items-center gap-1.5"><span className="hidden sm:inline-flex"><TeamLogo abbr={r.away.abbrName} size={20} /></span>{r.away.abbrName} @ <span className="hidden sm:inline-flex"><TeamLogo abbr={r.home.abbrName} size={20} /></span>{r.home.abbrName}</span> },
  { label: 'Root for', desc: `The side whose win helps this team; ${source}[].rootFor.`, text: r => r[r.rootFor].displayName, render: r => <span className="inline-flex items-center gap-1.5"><TeamLogo abbr={r[r.rootFor].abbrName} size={20} />{r[r.rootFor].displayName}</span>, logo: r => r[r.rootFor].abbrName },
  { label: 'Gain', desc: `How much higher the chance is with that result than with the other one, in percentage points; ${source}[].swing.`, text: r => `${Math.round(Math.abs(r.swing) * 100)} pts`, value: r => Math.abs(r.swing) * 100, z: '0" pts"', color: r => swingShade(r.swing * 100) },
]
const weekCol = { label: 'Week', desc: 'Week the game is played; winOutRisks[].week.', text: r => shortWeekName(r.week), sort: r => r.week }
const GAIN = what => `Gain is how many percentage points better their ${what} is if that team wins instead of losing.`
const seedCols = [
  { label: 'Finish', desc: 'Playoff seed, or missing the playoffs.', text: r => r.finish },
  { label: 'Chance', desc: 'How often the team finishes there in simulations; ceiling.seedOdds, and 1 - current.playoffs for missing out.', text: r => formatOdds(r.chance), value: r => r.chance, z: '0%', color: r => r.miss ? undefined : chanceShade(r.chance) },
]

export default function PlayoffPathPage() {
  const { abbr } = useParams()
  const [params] = useSearchParams()
  const value = params.get('season')
  const season = value != null && /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : undefined
  const path = usePlayoffLoad(`playoffs-path-${abbr.toUpperCase()}-${season ?? 'current'}-madden`, () => getPlayoffPath(abbr.toUpperCase(), season, 'madden'))
  const data = path.data
  const over = data?.simulations === 0
  const out = data != null && goalStatus(data, 'playoffs').state === 'out'
  const picture = usePlayoffLoad(data ? `playoffs-picture-${data.season}-madden` : null, () => getPlayoffPicture(data.season, 'madden'))
  const history = usePlayoffLoad(data && !over && !out ? `playoffs-history-${data.season}` : null, () => getPlayoffOddsHistory(data.season))
  const remaining = usePlayoffLoad(data && !over ? `playoffs-remaining-${data.season}` : null, () => getPlayoffRemaining(data.season))
  const leverage = usePlayoffLoad(out && data.nextGame ? `playoffs-leverage-${data.season}-madden-${data.nextWeek}` : null, () => getPlayoffLeverage(data.season, data.nextWeek, 'madden'))
  const clinch = usePlayoffLoad(data && lockedSeed(data, standingOf(data, picture.data)) ? `playoffs-clinch-${data.season}-madden` : null, () => getPlayoffClinch(data.season, 'madden'))
  const rival = out && data.scenarios && data.nextGame ? opponentOf(data.nextGame, data.team).abbrName : null
  const rivalPath = usePlayoffLoad(rival ? `playoffs-path-${rival}-${data.season}-madden` : null, () => getPlayoffPath(rival, data.season, 'madden'))
  if (path.loading || [picture, history, remaining, leverage, clinch, rivalPath].some(l => l.loading)) return <p className="text-muted">Loading path to the playoffs…</p>
  if (path.error || !data) return <><PageHeader title="Path to the playoffs" /><PlayoffError error={path.error} retry={path.retry}>No playoff path available for this team or season. Check the team abbreviation or try again later.</PlayoffError><Link className="text-accent" to="/playoffs">Back to Playoffs</Link></>

  const name = data.team.displayName
  const games = remaining.data?.games
  const nextWeek = data.nextWeek ?? remaining.data?.nextWeek
  const oddsAt = week => history.data?.snapshots?.find(s => s.week === week)?.teams.find(t => t.team.teamId === data.team.teamId)
  // Once games in this week are final, the fair comparison is with the start of the week, not the week before.
  const midWeek = nextWeek != null && picture.data?.throughWeek === nextWeek
  const before = nextWeek != null ? oddsAt(midWeek ? nextWeek : nextWeek - 1) : null
  const previous = before && { ...before, when: midWeek ? 'when the week started' : 'a week ago' }
  const story = pathStory(data, { picture: picture.data, clinch: clinch.data, previous, games, spoiler: spoilerLine(data, leverage.data, picture.data, rivalPath.data) })
  const header = <PageHeader title={<span className="inline-flex gap-3 items-center"><TeamLogo abbr={data.team.abbrName} />{name}: Path to the playoffs</span>} qualifier={[seasonLabel(data.season), recordText(data), standingLine(story.standing)].filter(Boolean).join(' · ')} />
  if (over || out) return <div className="space-y-7 max-w-3xl">{header}<Story data={data} story={story} /></div>

  const n = data.remainingGames
  const open = GOALS.map(g => g.value).filter(v => story.states[v].state === 'open')
  const blocks = scenarioBlocks(open, data, games)
  const finishes = finishRows(data, open)
  const seeds = seedRows(data, story.states)
  const goal = data.rootGoal ?? 'playoffs'
  const roots = rootGames(data)
  const help = helpfulGames(data)

  const own = ownGameLeft(data, games)
  const next = own ?? data.nextGame
  const upcoming = next ?? games?.find(g => hasTeam(g, data.team))
  const gameWeek = next && (next.week === nextWeek ? 'This week' : weekName(next.week))
  const gameTitle = upcoming && (next ? `${gameWeek}: ${upcoming.home.teamId === data.team.teamId ? 'vs' : 'at'} the ${opponentOf(upcoming, data.team).displayName}` : 'This week: off')
  const winProb = next && (data.nextGame?.winProb ?? (next.home.teamId === data.team.teamId ? next.homeWinProb : 1 - next.homeWinProb))
  // The last game uses the same figures as every other section, and proven results where there are any.
  const lossRow = data.winsNeeded.find(r => r.finalWins === data.wins) ?? data.nextGame?.ifLoss
  const proven = kind => Object.fromEntries(open.map(v => [v, ownResult(data.scenarios?.goals?.[v], data.team, own)[kind] === true]))
  const settle = (row, flags, to) => ({ ...row, ...Object.fromEntries(open.filter(v => flags[v]).map(v => [v, to])), proven: flags })
  const winRow = own ? settle(data.winOut, { ...proven('winIsEnough'), ...(data.winOut.controlsDestiny ? { playoffs: true } : {}) }, 1) : data.nextGame?.ifWin
  const loseRow = own ? lossRow && settle(lossRow, proven('lossIsFatal'), 0) : data.nextGame?.ifLoss
  const gameRows = [winRow && { result: 'Win', ...winRow }, loseRow && { result: 'Lose', ...loseRow }].filter(Boolean)
  const matters = gameRows.length === 2 ? open.filter(v => Math.abs(winRow[v] - loseRow[v]) >= 0.01) : []
  const decided = v => winRow.proven?.[v] && loseRow.proven?.[v]
  const gameGoals = matters.every(decided) ? [] : matters
  const schedule = finishes.keys.length === 0 && n > 1 ? gamesLeftLine(data, games) : null
  const gameLead = next && `They have ${aPct(winProb)} chance to win.`
  const flat = data.current.playoffs >= 0.05 || !winRow ? ' Neither result changes much in the race.' : ` Even with a win, their playoff chance would be ${formatOdds(winRow.playoffs).replace('<', 'less than ')}.`
  const seedsMove = seeds.rows.length > 1
  // In the final week the link carries one real way to the goal; before that, the team's own wins and the results that help most.
  const route = open.map(v => winningResults(data.scenarios?.goals?.[v], data.team)).find(Boolean)
  const helped = data.winOut.playoffs < 0.995 && data.winOutRisks.length + data.rootThisWeek.length > 0
  const tryIt = route ? route.length === 1 && own ? `Try a ${data.team.displayName} win in What-If` : 'Try one way it could happen in What-If' : n === 0 ? 'Try the games left in What-If' : `Try it in What-If: the ${name} ${n === 1 ? 'win' : 'win out'}${helped ? ' and get help' : ''}`

  return <div className="space-y-7 max-w-3xl">
    {header}
    <Story data={data} story={story} />
    {blocks.length > 0 && <FinalWeek data={data} blocks={blocks} />}
    {gameGoals.length > 0 && <PathTable title={gameTitle} lead={gameLead} note={schedule} data={data} rows={gameRows} cols={gameCols(gameGoals)} />}
    {next && !gameGoals.length && !matters.length && (open.length > 0 || seedsMove) && <section><Heading>{gameTitle}</Heading><p>{gameLead}{open.length > 0 && flat}</p>{schedule && <p>{schedule}</p>}</section>}
    {!next && upcoming && <section><Heading>{gameTitle}</Heading><p>They're back in {weekName(upcoming.week)} {upcoming.home.teamId === data.team.teamId ? 'against' : 'at'} the {opponentOf(upcoming, data.team).displayName}.</p></section>}
    {roots.length > 0 && <PathTable title="Who to root for this week" lead={GAIN(GOAL_CHANCE[goal])} data={data} rows={roots} cols={rootCols('rootThisWeek')} />}
    {help?.rows.length > 0 && <PathTable title="Who helps if they win out" lead={help.lead} note={GAIN('playoff chance')} data={data} rows={help.rows} cols={[weekCol, ...rootCols('winOutRisks')]} />}
    {n > 1 && finishes.keys.length > 0 && <PathTable title="What each finish gets them" lead={gamesLeftLine(data, games)} data={data} rows={finishes.rows} cols={finishCols(finishes.keys)} />}
    {seedsMove && <PathTable title={`Where the ${name} could finish`} note={seeds.trimmed ? 'Finishes below 0.5% are left out.' : null} data={data} rows={seeds.rows} cols={seedCols} />}
    {open.length > 0 && remaining.error && <PlayoffError error={remaining.error} retry={remaining.retry}>Could not load the remaining schedule.</PlayoffError>}
    {open.length > 0 && games && <Link className="inline-block field text-accent" to={pathScenario(data, games, route)}>{tryIt}</Link>}
  </div>
}
