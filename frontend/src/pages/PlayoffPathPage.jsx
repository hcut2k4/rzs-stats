import PlayoffError from '../components/playoffs/PlayoffError'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { getPlayoffPath, getPlayoffRemaining } from '../api/client'
import { usePlayoffLoad } from '../utils/usePlayoffLoad'
import { formatOdds, GOALS, probShade, chanceShade, swingShade } from '../utils/playoffOdds'
import { pathScenario } from '../utils/playoffScenario'
import { verdict, winOutAnswer, winsTarget } from '../utils/pathCopy'
import { recordText } from '../utils/teamProfile'
import { seasonLabel } from '../utils/seasons'
import PageHeader from '../components/PageHeader'
import ExportMenu from '../components/ExportMenu'
import PlayoffDataTable from '../components/team/PlayoffDataTable'
import { TeamLogo } from '../components/TeamLogo'
import ClinchBadge, { markerOdds, markerValue } from '../components/playoffs/ClinchBadge'

const Heading = ({ children }) => <h2 className="font-display font-bold uppercase text-xl leading-none mb-2">{children}</h2>
function PathTable({ title, lead, note, rows, cols, data }) {
  const notes = [lead, note].filter(Boolean)
  const spec = { name: `${data.team.displayName} — ${title}`, qualifier: seasonLabel(data.season), description: title, rows, cols, notes, context: notes.map(text => ({ kind: 'footnote', text })), api: { path: `/playoffs/path/${data.team.abbrName}`, params: { season: data.season, rules: data.rules }, fields: Object.fromEntries(cols.map(c => [c.label, c.desc])) } }
  return <section aria-label={title}><Heading>{title}</Heading>{lead && <p>{lead}</p>}{note && <p className="text-sm text-muted my-1">{note}</p>}<PlayoffDataTable title={title} spec={spec} /></section>
}
const GOAL_LINES = {
  playoffs: ['Clinch a playoff spot', 'Eliminated from the playoffs'],
  division: ['Clinch the division', 'Out of the division race'],
  oneSeed: ['Clinch the No. 1 seed', 'Out of the running for the No. 1 seed'],
}
const FULL_LIST = 'Each list shows at most six combinations, simplest first, so a list of six may leave others out.'
function scenarioGroups(goals) {
  return GOALS.flatMap(({ value, label }) => {
    const { status, clinchedBy, eliminatedBy } = goals[value]
    const line = (text, entries = []) => ({ goal: label, text, entries: entries.map(e => e.text) })
    if (status !== 'open') return [line(status === 'in' ? 'already clinched' : 'out of reach')]
    const [clinch, out] = GOAL_LINES[value]
    return [
      clinchedBy.length ? line(`${clinch} with any of these`, clinchedBy)
        : line(eliminatedBy.length ? 'still open, with no short list of ways to clinch it' : 'still open, with no short list of results to show'),
      ...(eliminatedBy.length ? [line(`${out} with any of these`, eliminatedBy)] : []),
    ]
  })
}
const scenarioCols = [
  { label: 'Goal', desc: 'Postseason goal.', text: r => r.goal },
  { label: 'Outcome', desc: 'Where the goal stands, or what the listed results do; scenarios.goals[].status.', text: r => r.text },
  { label: 'Results', desc: 'Each row is one combination of results that is enough on its own. Up to six of the simplest are listed; scenarios.goals[].clinchedBy and eliminatedBy.', text: r => r.result },
]
function FinalWeek({ data }) {
  const title = 'Final-week scenarios'
  const { assumes, goals } = data.scenarios
  const groups = scenarioGroups(goals)
  const notes = [assumes, ...(groups.some(g => g.entries.length === 6) ? [FULL_LIST] : [])]
  const spec = { name: `${data.team.displayName} — ${title}`, qualifier: seasonLabel(data.season), description: title, cols: scenarioCols, rows: groups.flatMap(({ entries, ...group }) => (entries.length ? entries : ['']).map(result => ({ ...group, result }))), notes, context: notes.map(text => ({ kind: 'footnote', text })), api: { path: `/playoffs/path/${data.team.abbrName}`, params: { season: data.season, rules: data.rules }, fields: Object.fromEntries(scenarioCols.map(c => [c.label, c.desc])) } }
  return <section aria-label={title}>
    <div className="flex items-center justify-between flex-wrap gap-2 mb-2"><h2 className="font-display font-bold uppercase text-xl leading-none">{title}</h2><ExportMenu spec={spec} /></div>
    <div className="text-sm text-muted mb-3">{notes.map(note => <p key={note}>{note}</p>)}</div>
    <div className="space-y-3">{groups.map(group => group.entries.length
      ? <div key={group.text}><h3 className="font-semibold">{group.text}:</h3><ul className="list-disc pl-5 mt-1 space-y-0.5">{group.entries.map((entry, i) => <li key={i}>{entry}</li>)}</ul></div>
      : <p key={group.goal}><span className="font-semibold">{group.goal}:</span> {group.text}</p>)}</div>
  </section>
}
const chanceCol = (key, label, desc) => ({ label, desc, text: r => formatOdds(r[key]), value: r => r[key], z: '0%', color: r => (key === 'playoffs' ? probShade : chanceShade)(r[key]) })
const GOAL_ROWS = { playoffs: 'Make the playoffs', division: 'Win the division', oneSeed: 'Get the No. 1 seed' }
const goalCol = (key, label, desc) => ({ label, desc, text: r => markerOdds(r[key].p, r[key].marker), value: r => markerValue(r[key].p, r[key].marker), z: '0%', color: r => chanceShade(markerValue(r[key].p, r[key].marker)) })
const winOutCols = [
  { label: 'Goal', desc: 'What the team is playing for.', text: r => r.goal },
  goalCol('now', 'Right now', 'Chance with every remaining game simulated; current.'),
  goalCol('winOut', 'If they win out', 'Chance if this team wins every game it has left; winOut.'),
]
const winOutRows = ({ current, markers, winOut }) => GOALS.map(({ value }) => ({
  goal: GOAL_ROWS[value],
  now: { p: current[value], marker: markers?.[value] },
  winOut: { p: winOut[value], marker: value === 'playoffs' && winOut.controlsDestiny ? 'clinched' : markers?.[value] },
}))
const seedText = seed => `No. ${seed} seed (${seed === 1 ? 'first-round bye' : seed <= 4 ? 'division winner' : 'wild card'})`
const finishCols = [
  { label: 'Finish', desc: 'Playoff seed, or missing the playoffs.', text: r => r.finish },
  { label: 'Chance', desc: 'How often the team finishes there in simulations; ceiling.seedOdds, and 1 - current.playoffs for missing out.', text: r => formatOdds(r.chance, r.proven), value: r => r.chance, z: '0%', color: r => r.miss ? undefined : chanceShade(r.chance) },
]
function finishRows({ ceiling, current, markers }) {
  const clinched = markers?.playoffs === 'clinched'
  const topSeed = markers?.oneSeed === 'clinched'
  const ruledOut = seed => (topSeed && seed > 1) || (markers?.division === 'clinched' && seed > 4) || (markers?.division === 'eliminated' && seed <= 4) || (markers?.oneSeed === 'eliminated' && seed === 1)
  return [
    ...ceiling.seedOdds.map((chance, i) => ({ finish: seedText(i + 1), chance, proven: (chance === 0 && ruledOut(i + 1)) || (topSeed && i === 0) })),
    { finish: 'Miss the playoffs', chance: clinched ? 0 : 1 - current.playoffs, proven: clinched, miss: true },
  ]
}
const rootCols = [
  { label: 'Game', desc: 'Away team at home team.', text: r => `${r.away.abbrName} @ ${r.home.abbrName}`, logos: r => [r.away.abbrName, r.home.abbrName], render: r => <span className="inline-flex items-center gap-1.5"><TeamLogo abbr={r.away.abbrName} size={20} />{r.away.abbrName} @ <TeamLogo abbr={r.home.abbrName} size={20} />{r.home.abbrName}</span> },
  { label: 'Root for', desc: 'The side whose result helps this team; rootFor.', text: r => r.rootFor === 'tie' ? 'Tie' : r[r.rootFor].displayName, render: r => r.rootFor === 'tie' ? 'Tie' : <span className="inline-flex items-center gap-1.5"><TeamLogo abbr={r[r.rootFor].abbrName} size={20} />{r[r.rootFor].displayName}</span>, logo: r => r.rootFor === 'tie' ? null : r[r.rootFor].abbrName },
  { label: 'Difference', desc: 'How far the playoff chance moves between the two results, in percentage points; swing.', text: r => `${Math.round(Math.abs(r.swing) * 100)} points`, value: r => Math.abs(r.swing) * 100, z: '0" points"', color: r => swingShade(r.swing * 100) },
]
const DIFFERENCE = 'Difference is how many percentage points their playoff chance moves depending on who wins.'

export default function PlayoffPathPage() {
  const { abbr } = useParams()
  const [params] = useSearchParams()
  const value = params.get('season')
  const season = value != null && /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : undefined
  const rules = 'madden'
  const path = usePlayoffLoad(`playoffs-path-${abbr.toUpperCase()}-${season ?? 'current'}-${rules}`, () => getPlayoffPath(abbr.toUpperCase(), season, 'madden'))
  const data = path.data
  // remainingGames counts this team's own games; others can still be playing after it is done.
  const done = data?.remainingGames === 0
  const settled = data?.simulations === 0
  const showWhatIf = data != null && data.markers?.playoffs !== 'eliminated' && (!done || data.rootThisWeek.length > 0)
  const remaining = usePlayoffLoad(showWhatIf ? `playoffs-remaining-${data.season}` : null, () => getPlayoffRemaining(data.season))
  if (path.loading) return <p className="text-muted">Loading path to the playoffs…</p>
  if (path.error || !data) return <><PageHeader title="Path to the playoffs" /><PlayoffError error={path.error} retry={path.retry}>No playoff path available for this team or season. Check the team abbreviation or try again later.</PlayoffError><Link className="text-accent" to="/playoffs">Back to Playoffs</Link></>
  const name = data.team.displayName
  const out = data.markers?.playoffs === 'eliminated'
  const clinched = data.markers?.playoffs === 'clinched'
  const { title, text } = verdict(data)
  const target = winsTarget(data)
  const openGoals = GOALS.filter(g => data.markers?.[g.value] == null)
  const watch = data.winOutRisks.length > 0 || data.rootThisWeek.length > 0
  return <div className="space-y-7">
    <header><PageHeader title={<span className="inline-flex gap-3 items-center"><TeamLogo abbr={data.team.abbrName} />{name}: Path to the playoffs</span>} qualifier={`${seasonLabel(data.season)} · ${recordText(data)}`} />{Object.values(data.markers ?? {}).some(Boolean) && <ClinchBadge markers={data.markers} />}</header>
    <section><Heading>{title}</Heading><p className="max-w-3xl">{text}</p>{settled && <Link className="inline-block mt-2 text-accent hover:underline" to={`/playoffs?season=${data.season}`}>See the playoff bracket →</Link>}</section>
    {data.scenarios != null && <FinalWeek data={data} />}
    <div className="space-y-7 max-w-3xl">
      {!done && <PathTable title={out || clinched ? 'Chances by final record' : `How many wins do the ${name} need?`} lead={out || clinched ? null : target} note={openGoals.length ? 'Each row shows how likely that final record is, and how often it is good enough for each goal.' : 'How likely each final record is.'} data={data} rows={[...data.winsNeeded].reverse()} cols={[{ label: 'Final record', desc: 'Final regular-season record; record.', text: r => r.record, sort: r => r.finalWins }, chanceCol('chance', 'How likely', 'How often the team finishes with this record in simulations; chance.'), ...openGoals.map(g => chanceCol(g.value, g.label, `How often this record is good enough: ${GOAL_ROWS[g.value].toLowerCase()}; ${g.value}.`))]} />}
      {!out && !done && openGoals.length > 0 && <PathTable title={`What if the ${name} win out?`} lead={winOutAnswer(data)} data={data} rows={winOutRows(data)} cols={winOutCols} />}
      {!done && data.winOutRisks.length > 0 && <PathTable title={`Who else to root for if the ${name} win out`} note={`These results still matter even if the ${name} win every game. ${DIFFERENCE}`} data={data} rows={data.winOutRisks} cols={rootCols} />}
      {data.rootThisWeek.length > 0 ? <PathTable title="Who to root for this week" note={DIFFERENCE} data={data} rows={data.rootThisWeek} cols={rootCols} />
        : !out && !clinched && !done && <section><Heading>Who to root for this week</Heading><p>Just the {name}. No other game this week moves their playoff chance by even 2 percentage points.</p></section>}
      {!out && !settled && <PathTable title={`Where could the ${name} finish?`} lead={data.ceiling.bestSeed == null ? null : `Best case in our simulations: the No. ${data.ceiling.bestSeed} seed.`} data={data} rows={finishRows(data)} cols={finishCols} />}
      {showWhatIf && <>{remaining.loading && <p className="text-muted">Loading What-If…</p>}{remaining.error && <PlayoffError error={remaining.error} retry={remaining.retry}>Could not load the remaining schedule for What-If.</PlayoffError>}{remaining.data && <Link className="inline-block field text-accent" to={pathScenario(data, remaining.data.games)}>{done ? 'Try it in What-If: the results above go their way' : `Try it in What-If: the ${name} win out${watch ? ' and the games above go their way' : ''}`}</Link>}</>}
    </div>
  </div>
}
