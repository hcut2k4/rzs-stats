import PlayoffError from '../components/playoffs/PlayoffError'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { getPlayoffPath, getPlayoffRemaining } from '../api/client'
import { usePlayoffLoad } from '../utils/usePlayoffLoad'
import { formatOdds, GOALS, probShade, chanceShade, swingShade } from '../utils/playoffOdds'
import { pathScenario } from '../utils/playoffScenario'
import { recordText } from '../utils/teamProfile'
import { seasonLabel } from '../utils/seasons'
import PageHeader from '../components/PageHeader'
import ExportMenu from '../components/ExportMenu'
import PlayoffDataTable from '../components/team/PlayoffDataTable'
import { TeamLogo } from '../components/TeamLogo'
import ClinchBadge, { markerOdds } from '../components/playoffs/ClinchBadge'

function PathTable({ title, rows, cols, data, notes = [] }) {
  const spec = { name: `${data.team.displayName} — ${title}`, qualifier: `${seasonLabel(data.season)}`, description: title, rows, cols, notes, context: [...notes.map(text => ({ kind: 'footnote', text })), ...(!rows.length ? [{ kind: 'summary', text: 'No games with a meaningful swing listed.' }] : [])], api: { path: `/playoffs/path/${data.team.abbrName}`, params: { season: data.season, rules: data.rules }, fields: Object.fromEntries(cols.map(c => [c.label, c.desc])) } }
  return <section aria-label={title}><h2 className="font-display font-bold uppercase text-xl leading-none mb-2">{title}</h2>{notes.map(note => <p key={note} className="text-sm text-muted mb-2">{note}</p>)}{rows.length ? <PlayoffDataTable title={title} spec={spec} /> : <div className="flex items-center justify-between flex-wrap gap-2"><p className="text-muted text-sm">No games with a meaningful swing listed.</p><ExportMenu spec={spec} /></div>}</section>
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
const markerProof = (key, marker) => r => (marker === 'clinched' && r[key] === 1) || (marker === 'eliminated' && r[key] === 0)
const seedProof = (markers, settled) => r => settled || (r.chance === 0 && (markers?.playoffs === 'eliminated' || (markers?.division === 'eliminated' && r.seed <= 4) || (markers?.oneSeed === 'eliminated' && r.seed === 1)))
const chanceCol = (key, label, proven = () => false) => ({ label, desc: `Probability of ${label}; ${key}.`, text: r => formatOdds(r[key], proven(r)), value: r => r[key], z: '0%', color: r => (key === 'playoffs' ? probShade : chanceShade)(r[key]) })
const rootCols = [
  { label: 'Game', desc: 'Away team at home team.', text: r => `${r.away.abbrName} @ ${r.home.abbrName}`, logos: r => [r.away.abbrName, r.home.abbrName], render: r => <span className="inline-flex items-center gap-1.5"><TeamLogo abbr={r.away.abbrName} size={20} />{r.away.abbrName} @ <TeamLogo abbr={r.home.abbrName} size={20} />{r.home.abbrName}</span> },
  { label: 'Root for', desc: 'The side whose result helps this team; rootFor.', text: r => r.rootFor === 'tie' ? 'Tie' : r[r.rootFor].displayName, render: r => r.rootFor === 'tie' ? 'Tie' : <span className="inline-flex items-center gap-1.5"><TeamLogo abbr={r[r.rootFor].abbrName} size={20} />{r[r.rootFor].displayName}</span>, logo: r => r.rootFor === 'tie' ? null : r[r.rootFor].abbrName },
  { label: 'Swing', desc: 'Magnitude of playoff probability change in percentage points; swing.', text: r => `${Math.round(Math.abs(r.swing) * 100)} pp`, value: r => Math.abs(r.swing) * 100, z: '0" pp"', color: r => swingShade(r.swing * 100) },
]
const emptyWatchSpec = data => ({ name: `${data.team.displayName} — Games to watch`, qualifier: seasonLabel(data.season), description: 'Win-out risks and helpful results this week. Neither has games with a meaningful swing.', context: [{ kind: 'summary', text: 'No games with a meaningful swing listed for winning out or rooting this week.' }], rows: [], cols: rootCols, api: { path: `/playoffs/path/${data.team.abbrName}`, params: { season: data.season, rules: data.rules }, fields: { Games: 'winOutRisks and rootThisWeek' } } })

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
  const destiny = out ? `Can the ${name} still make the playoffs?` : clinched || done ? `Are the ${name} in?` : `Do the ${name} control their destiny?`
  const answer = out ? `No. The ${name} are eliminated from the playoffs.`
    : clinched ? `Yes. The ${name} have clinched a playoff spot.`
    : done ? `Not settled. The ${name} have played all their games and make the playoffs ${formatOdds(data.current.playoffs)} of the time in simulations.`
    : data.winOut.controlsDestiny ? `Yes. If the ${name} win out, a playoff spot is guaranteed.`
    : `Not guaranteed. In simulations where the ${name} win out, they make the playoffs ${formatOdds(data.winOut.playoffs)} of the time, but no spot is proven.`
  return <div className="space-y-5">
    <header><PageHeader title={<span className="inline-flex gap-3 items-center"><TeamLogo abbr={data.team.abbrName} />{data.team.displayName}: Path to the playoffs</span>} qualifier={`${seasonLabel(data.season)} · ${recordText(data)}`} /><ClinchBadge markers={data.markers} /></header>
    {data.scenarios != null && <FinalWeek data={data} />}
    <section><h2 className="font-display font-bold uppercase text-xl leading-none mb-3">{destiny}</h2><p>{answer}</p>{!out && !done && <p className="text-sm text-muted mt-2">If the {name} win out: {GOALS.map(g => `${g.label} ${markerOdds(data.winOut[g.value], g.value === 'playoffs' && data.winOut.controlsDestiny ? 'clinched' : data.markers?.[g.value])}`).join(' · ')}</p>}</section>
    <section><h2 className="font-display font-bold uppercase text-xl leading-none mb-3">{settled ? `Where did the ${name} finish?` : `How high can the ${name} finish?`}</h2><p>{out ? settled ? `The ${name} missed the playoffs.` : 'No playoff seed is possible.' : settled ? `Final seed: No. ${data.ceiling.bestSeed}` : data.ceiling.bestSeed == null ? `No simulation had the ${name} making the playoffs.` : `Best seed reached in simulations: No. ${data.ceiling.bestSeed}`}</p></section>
    <PathTable title="Seed distribution" data={data} rows={data.ceiling.seedOdds.map((chance, i) => ({ seed: i + 1, chance }))} cols={[{ label: 'Seed', desc: 'Playoff seed, 1–7.', text: r => String(r.seed), value: r => r.seed, z: '0' }, chanceCol('chance', 'Chance', seedProof(data.markers, settled))]} />
    <PathTable title={out || clinched || done ? 'Chances by final record' : `How many wins do the ${name} need?`} data={data} rows={data.winsNeeded} cols={[{ label: 'Final record', desc: 'Final regular-season record; record.', text: r => r.record, sort: r => r.finalWins }, chanceCol('chance', 'Chance of record', () => done), ...GOALS.map(g => chanceCol(g.value, g.label, markerProof(g.value, data.markers?.[g.value])))]} />
    {!data.winOutRisks.length && !data.rootThisWeek.length
      ? !done && <div className="flex items-center justify-between flex-wrap gap-2"><p className="text-sm text-muted">No games with a meaningful swing listed for winning out or rooting this week.</p><ExportMenu spec={emptyWatchSpec(data)} /></div>
      : <>{!done && <PathTable title={`If the ${name} win out, what can still go wrong`} data={data} rows={data.winOutRisks} cols={rootCols} />}<PathTable title="Root for this week" data={data} rows={data.rootThisWeek} cols={rootCols} /></>}
    {showWhatIf && <>{remaining.loading && <p className="text-muted">{done ? 'Loading helpful results…' : 'Loading win-out scenario…'}</p>}{remaining.error && <PlayoffError error={remaining.error} retry={remaining.retry}>Could not load the remaining schedule for What-If.</PlayoffError>}{remaining.data && <Link className="inline-block field text-accent" to={pathScenario(data, remaining.data.games)}>{done ? 'Load helpful results into What-If' : 'Load win out + helpful results into What-If'}</Link>}</>}
  </div>
}
