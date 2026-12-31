import { SeedBar } from './SeedBar'
import SeedLegend from './SeedLegend'
import PlayoffError from './PlayoffError'
import OddsHistory from './OddsHistory'
import InfoTip from '../InfoTip'
import { SortTh, useSorter } from '../SortTh'
import ClinchBadge, { useClinch, teamMarker, markerOdds, markerValue, markerSort, clinchIcons, ClinchKey } from './ClinchBadge'
import { clinchExportSpec } from '../../utils/clinchMarks'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { getPlayoffOdds, getPlayoffCalibration, getPlayoffChampionship } from '../../api/client'
import ExportMenu from '../ExportMenu'
import { TeamLogo } from '../TeamLogo'
import { useLoad } from '../../utils/useLoad'
import { usePlayoffLoad } from '../../utils/usePlayoffLoad'
import { usePlayoffView } from '../../utils/playoffView'
import { formatOdds, formatComputed, GOALS, probShade, chanceShade, SEED_COLORS } from '../../utils/playoffOdds'
import { seasonLabel, seasonNumber } from '../../utils/seasons'
import { recordText } from '../../utils/teamProfile'

export function TeamLink({ team, season, path = false }) {
  return <Link className="inline-flex items-center gap-2 font-semibold hover:text-accent whitespace-nowrap" to={path ? `/playoffs/${team.abbrName}?season=${season}` : `/teams/${team.abbrName}?season=${seasonNumber(season)}`} ><TeamLogo abbr={team.abbrName} size={20} />{team.displayName}</Link>
}

const CALIBRATION_EXPLANATION = 'Do teams given a 70% chance to win actually win about 70% of the time? This checks Elo game predictions against completed regular-season results, rather than testing simulated playoff outcomes.'
const calibrationSummary = data => `${data.games.toLocaleString()} games · Brier score: ${data.brier?.toFixed(3) ?? '—'} vs a coin flip: ${data.coinFlipBrier?.toFixed(3) ?? '—'}. Lower is better; zero is perfect.`
const simulationCount = (data, championship) => (data.simulations || championship?.simulations || 0).toLocaleString()
const simulationSummary = (data, championship) => `${simulationCount(data, championship)} simulations · computed ${formatComputed(data.computedAt)}`

export function Calibration({ season }) {
  const [open, setOpen] = useState(false)
  const sorter = useSorter({ key: 'Bucket', asc: true })
  const { data, loading, error } = useLoad(open ? `playoffs-calibration-${season}` : null, () => getPlayoffCalibration(season))
  const spec = data && {
    name: 'Elo accuracy check', qualifier: seasonLabel(season), rows: sorter.apply(data.buckets, { Bucket: r => r.low, Games: r => r.games, Predicted: r => r.predicted, Actual: r => r.actual }),
    context: [{ kind: 'summary', text: calibrationSummary(data) }, { kind: 'footnote', text: CALIBRATION_EXPLANATION }],
    description: `Home-team win probability vs actual home win rate. Brier score ${data.brier}; coin flip ${data.coinFlipBrier}; ${data.games} games. Lower Brier is better.`,
    cols: [
      { label: 'Bucket', desc: 'Home win probability range.', text: r => `${Math.round(r.low * 100)}–${Math.round(r.high * 100)}%` },
      { label: 'Games', desc: 'Completed games in the bucket.', text: r => String(r.games), value: r => r.games, z: '0' },
      ...['predicted', 'actual'].map(key => ({ label: key === 'predicted' ? 'Predicted' : 'Actual', desc: key === 'predicted' ? 'Average predicted home win probability.' : 'Actual home win rate; ties count half.', text: r => `${Math.round(r[key] * 100)}%`, value: r => r[key], z: '0%' })),
    ], api: { path: '/playoffs/calibration', params: { season }, fields: { Bucket: 'low, high', Games: 'games', Predicted: 'predicted', Actual: 'actual' } },
  }
  return <details className="border-t border-line pt-3 mt-8" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary className="cursor-pointer font-semibold">How accurate are these probabilities?</summary>
    <p className="text-sm text-muted my-3">{CALIBRATION_EXPLANATION}</p>
    {loading && <p>Loading…</p>}{error && <p className="text-muted">Accuracy check unavailable.</p>}
    {data && <><p className="text-sm mb-3">{data.games.toLocaleString()} games · Brier score: {data.brier?.toFixed(3) ?? '—'} vs a coin flip: {data.coinFlipBrier?.toFixed(3) ?? '—'}. Lower is better; zero is perfect.</p><div className="flex justify-end mb-2"><ExportMenu spec={spec} /></div><div className="overflow-x-auto border-y border-rule whitespace-nowrap"><table aria-label="Calibration buckets" className="w-full text-sm num"><thead><tr className="border-b border-rule">{spec.cols.map(c => <SortTh key={c.label} tip={c.desc} sortKey={c.label} state={sorter.sort} onSort={sorter.click}>{c.label}</SortTh>)}</tr></thead><tbody>{spec.rows.map((r, i) => <tr key={r.low} className={`border-t border-line ${i % 2 ? 'bg-surface' : 'bg-bg'}`}>{spec.cols.map(c => <td className="px-2 py-1.5 num" key={c.label}>{c.text(r)}</td>)}</tr>)}</tbody></table></div></>}
  </details>
}

const ROUND_COLS = [
  ['round2', 'Reach round 2', 'Chance of reaching round 2, including a first-round bye.'],
  ['conferenceFinal', 'Conference final', 'Chance of reaching the conference final.'],
]
const TITLE_COLS = [
  ['final', 'Conf. title', 'Chance of winning the conference and reaching the final.'],
  ['champion', 'Title', 'Chance of winning the championship.'],
]
const titleOdds = (row, key) => formatOdds(row.title?.[key], row.title?.proven?.includes(key))

function visibleTeams(conference, picture, championship, playoffView) {
  if (!playoffView) return conference.teams
  const seeds = picture?.conferences?.find(c => c.name === conference.name)?.seeds
  if (seeds?.length) {
    const ids = new Set(seeds.map(s => s.team.teamId))
    return conference.teams.filter(r => ids.has(r.team.teamId))
  }
  return conference.teams.filter(r => (championship?.teams.find(t => t.team.teamId === r.team.teamId)?.playoffs ?? r.odds.playoffs) > 0)
}

const TEAM_TIP = 'Team and proven clinch or elimination status.'
const RECORD_TIP = 'Regular-season record; sorts by winning percentage.'
const SEEDS_TIP = 'Chances of seeds 1–7. Sorts by seed strength, weighted toward higher seeds; missing the field counts zero.'
const sortNote = sorter => `sorted by ${sorter.sort.key} ${sorter.sort.asc ? 'ascending' : 'descending'}`

function sortedOddsRows(conference, sorter, { clinch, championship, playoffView, picture }) {
  const getters = {
    team: r => r.team.displayName,
    record: r => (r.wins + (r.ties ?? 0) / 2) / (r.wins + r.losses + (r.ties ?? 0) || 1),
    ...Object.fromEntries(GOALS.map(g => [g.value, r => markerSort(r.odds[g.value], r.markers?.[g.value])])),
    ...Object.fromEntries([...ROUND_COLS, ...TITLE_COLS].map(([key]) => [key, r => markerSort(r.title?.[key], r.title?.proven?.includes(key) ? r.title[key] ? 'clinched' : 'eliminated' : null)])),
    seeds: r => r.seedOdds.reduce((sum, p, i) => sum + p * (8 - i), 0),
  }
  const teams = visibleTeams(conference, picture, championship, playoffView)
  return sorter.apply(teams.map(r => ({ ...r, conference: conference.name, markers: teamMarker(clinch, r.team.teamId), title: championship?.teams.find(t => t.team.teamId === r.team.teamId) })), getters)
}

function probabilityCols(playoffView, barWidth) {
  const goalCols = playoffView ? [] : GOALS.map(g => ({ key: g.value, label: g.label, desc: `Chance of ${g.value === 'playoffs' ? 'making the playoffs. Green is high; red is low' : g.value === 'division' ? 'winning the division' : 'earning the No. 1 seed'}.`, text: r => markerOdds(r.odds[g.value], r.markers?.[g.value]), value: r => markerValue(r.odds[g.value], r.markers?.[g.value]), z: '0%', color: r => (g.value === 'playoffs' ? probShade : chanceShade)(markerValue(r.odds[g.value], r.markers?.[g.value])) }))
  const makeTitleCol = ([key, label, desc]) => ({ key, label, desc, text: r => titleOdds(r, key), value: r => r.title?.[key] ?? null, z: '0%', color: r => chanceShade(r.title?.[key]) })
  const titleCols = (playoffView ? [...ROUND_COLS, ...TITLE_COLS] : [...TITLE_COLS, ...ROUND_COLS]).map(makeTitleCol)
  const displayedTitleCols = playoffView ? titleCols : titleCols.slice(0, 2)
  const seedCols = playoffView ? [] : Array.from({ length: 7 }, (_, i) => ({ label: `Seed ${i + 1}`, desc: `Chance of finishing as seed ${i + 1}.`, imageHidden: i > 0, ...(i === 0 ? { image: { label: 'Seeds' }, stack: r => Object.assign(r.seedOdds.map((value, seed) => ({ value, color: SEED_COLORS[seed] })), { text: false }), barWidth } : {}), text: r => formatOdds(r.seedOdds[i]), value: r => r.seedOdds[i] ?? null, z: '0%' }))
  return { goalCols, titleCols, displayedTitleCols, seedCols }
}

function probabilitySpec({ name, rows, data, championship, playoffView, barWidth, note, lead = [] }) {
  const { goalCols, titleCols, displayedTitleCols, seedCols } = probabilityCols(playoffView, barWidth)
  return clinchExportSpec({
    name, qualifier: seasonLabel(data.season), rows,
    description: playoffView ? 'Chances of advancing through the playoffs and winning the championship.' : 'Playoff, division, No. 1 seed, conference title and championship chances.',
    context: [
      { kind: 'summary', text: simulationSummary(data, championship) },
      ...(!playoffView ? [{ kind: 'legend', items: [{ label: 'Division winners' }, ...SEED_COLORS.slice(0, 4).map((swatch, i) => ({ label: String(i + 1), swatch })), { label: '·' }, { label: 'Wild cards' }, ...SEED_COLORS.slice(4).map((swatch, i) => ({ label: String(i + 5), swatch }))] }] : []),
    ],
    notes: [`${simulationCount(data, championship)} simulations, computed ${formatComputed(data.computedAt)}. Elo and home field determine game probabilities; ratings stay fixed within each simulation, with no simulated ties.`],
    guide: [...lead, { label: 'Team', desc: TEAM_TIP }, { label: 'Record', desc: RECORD_TIP }, ...goalCols, ...displayedTitleCols, ...(!playoffView ? [{ label: 'Seeds', desc: SEEDS_TIP }] : [])],
    cols: [
      ...lead,
      { label: 'Team', desc: 'Team name.', text: r => r.team.displayName, logo: r => r.team.abbrName, weight: () => 'bold' },
      { label: 'Record', desc: 'Completed regular-season record.', text: recordText },
      ...goalCols, ...titleCols, ...seedCols,
    ],
    api: { path: '/playoffs/odds', params: { season: data.season, rules: data.rules }, note: `${note} Title columns come from GET /api/playoffs/championship with the same season and rules.`, fields: { Team: 'team.displayName', Record: 'wins-losses[-ties]', ...Object.fromEntries(lead.map(c => [c.label, 'conferences[].name'])), ...Object.fromEntries(goalCols.map(g => [g.label, `odds.${g.key}`])), ...Object.fromEntries(titleCols.map(c => [c.label, `/playoffs/championship teams[].${c.key}, matched by team.teamId`])), ...(!playoffView ? { Seeds: 'seedOdds[0..6]' } : {}) } },
  }, r => clinchIcons(r.markers))
}

function ConferenceProbability({ conference, rows, sorter, data, championship, focused, playoffView }) {
  const barWidth = focused ? 112 : 52
  const { goalCols, displayedTitleCols } = probabilityCols(playoffView, barWidth)
  const spec = probabilitySpec({ name: `${conference.name} playoff probability`, rows, data, championship, playoffView, barWidth, note: `${conference.name}; ${sortNote(sorter)}.` })
  const header = (key, label, tip) => <SortTh key={key} sortKey={key} tip={tip} state={sorter.sort} onSort={sorter.click} className={key === 'team' ? '!px-1' : 'text-right !px-1'}>{label}</SortTh>
  return <section aria-label={`${conference.name} probability`} className="min-w-0">
    <div className="flex justify-between flex-wrap gap-2 mb-2"><h2 className="font-display font-bold uppercase text-xl leading-none">{conference.name}</h2><ExportMenu spec={spec} /></div>
    <div className="overflow-x-auto border-y border-rule whitespace-nowrap"><table className="w-full text-sm num" aria-label={`${conference.name} playoff probability`}>
      <thead><tr className="border-b border-rule">
        {header('team', 'Team', TEAM_TIP)}
        {header('record', 'Record', RECORD_TIP)}
        {goalCols.map(c => header(c.key, c.label, c.desc))}
        {displayedTitleCols.map(c => header(c.key, c.label, c.desc))}
        {!playoffView && header('seeds', 'Seeds', SEEDS_TIP)}
      </tr></thead>
      <tbody>{rows.map((r, i) => <tr key={r.team.teamId} className={`border-t border-line ${i % 2 ? 'bg-surface' : 'bg-bg'}`}>
        <td className="px-1 py-1.5"><span className="inline-flex items-center gap-1.5"><TeamLink team={r.team} season={data.season} /><ClinchBadge markers={r.markers} compact /></span></td>
        <td className="px-1 num text-right">{recordText(r)}</td>
        {goalCols.map(c => <td key={c.key} className="px-1 num text-right" style={{ background: c.color(r) }}>{c.text(r)}</td>)}
        {displayedTitleCols.map(c => <td key={c.key} className="px-1 num text-right" style={{ background: c.color(r) }}>{playoffView ? c.text(r) : <InfoTip text={`Reach round 2: ${titleOdds(r, 'round2')}; conference final: ${titleOdds(r, 'conferenceFinal')}.`}><span>{c.text(r)}</span></InfoTip>}</td>)}
        {!playoffView && <td className="px-1"><SeedBar seedOdds={r.seedOdds} size={barWidth} /></td>}
      </tr>)}</tbody>
    </table></div>
  </section>
}

const COMBINED_COL = { label: 'Conference', desc: 'Conference, AFC or NFC.', text: r => r.conference }

function ProbabilityTables({ conf, data, clinch, championship, playoffView, picture }) {
  const initial = { key: playoffView ? 'champion' : 'playoffs', asc: false }
  const sorters = [useSorter(initial), useSorter(initial)]
  const tables = data.conferences.map((conference, i) => ({ conference, sorter: sorters[i], rows: sortedOddsRows(conference, sorters[i], { clinch, championship, playoffView, picture }) }))
  const displayed = tables.filter(t => !conf || tables.length === 1 || t.conference.name === conf)
  const both = displayed.length > 1
  return <>
    {both && <div className="flex items-center justify-end flex-wrap gap-2 mb-2"><span className="text-xs text-muted">Both conferences</span><ExportMenu spec={probabilitySpec({ name: 'Playoff probability — Both conferences', rows: displayed.flatMap(t => t.rows), data, championship, playoffView, barWidth: 52, lead: [COMBINED_COL], note: `${displayed.map(t => `${t.conference.name} ${sortNote(t.sorter)}`).join('; ')}.` })} /></div>}
    <div className={`grid grid-cols-1 ${conf || data.conferences.length === 1 ? '' : 'xl:grid-cols-2'} gap-4`}>{displayed.map(t => <ConferenceProbability key={t.conference.name} {...t} data={data} championship={championship} focused={!!conf} playoffView={playoffView} />)}</div>
  </>
}

export default function OddsTab({ season, rules, playoffView: playoffViewProp, picture: pictureProp }) {
  const [view, setView] = useState('table')
  const [params, setParams] = useSearchParams()
  const conf = ['AFC', 'NFC'].includes(params.get('conf')) ? params.get('conf') : null
  const setConference = value => setParams(prev => {
    const next = new URLSearchParams(prev)
    value ? next.set('conf', value) : next.delete('conf')
    return next
  }, { replace: true })
  const loaded = usePlayoffView(playoffViewProp === undefined ? season : null)
  const playoffView = playoffViewProp ?? loaded.playoffView
  const picture = pictureProp ?? loaded.picture
  const clinch = useClinch(season, rules)
  const { data, loading, error, retry } = usePlayoffLoad(season == null ? null : `playoffs-odds-${season}-${rules}`, () => getPlayoffOdds(season, 'madden'))
  const championship = usePlayoffLoad(season == null ? null : `playoffs-championship-${season}-${rules}`, () => getPlayoffChampionship(season, 'madden'))
  if (loading || (playoffView && championship.loading)) return <p className="text-muted">Loading…</p>
  if (error) return <PlayoffError error={error} retry={retry}>Could not load playoff probability.</PlayoffError>
  if (!data?.conferences?.some(c => c.teams.length)) return <p className="text-muted">No playoff probability available.</p>
  const displayedConferences = data.conferences.filter(c => !conf || data.conferences.length === 1 || c.name === conf)
  return <>
    <div className="flex flex-wrap gap-2 mb-2">
    <div className="flex border border-line rounded overflow-hidden w-fit" role="group" aria-label="Probability view">
      {[['table', 'Table'], ['history', 'Over time']].map(([key, label]) => <button type="button" key={key} aria-pressed={view === key} onClick={() => setView(key)} className={`px-2 py-1 text-xs font-medium ${view === key ? 'bg-ink text-bg' : 'text-muted hover:text-ink'}`}>{label}</button>)}
    </div>
    {view === 'table' && data.conferences.length > 1 && <div className="flex border border-line rounded overflow-hidden w-fit" role="group" aria-label="Conference focus">
      {[[null, 'Both'], ['AFC', 'AFC'], ['NFC', 'NFC']].map(([key, label]) => <button type="button" key={label} aria-pressed={conf === key} onClick={() => setConference(key)} className={`px-2 py-1 text-xs font-medium ${conf === key ? 'bg-ink text-bg' : 'text-muted hover:text-ink'}`}>{label}</button>)}
    </div>}
    </div>
    <p className="text-xs text-muted mb-2">{simulationSummary(data, championship.data)}</p>
    {view === 'history' ? <OddsHistory key={data.season} season={data.season} currentTeams={data.conferences.flatMap(c => c.teams)} /> : <>
      {championship.error && <p className="text-xs text-muted mb-2">{playoffView ? 'Title probabilities unavailable.' : 'Title probabilities unavailable. Playoff probabilities are shown below.'}</p>}
      {displayedConferences.some(c => visibleTeams(c, picture, championship.data, playoffView).some(r => clinchIcons(teamMarker(clinch, r.team.teamId)).length)) && <div className="mb-3"><ClinchKey /></div>}
      {!playoffView && <SeedLegend />}
      <ProbabilityTables key={playoffView ? 'playoffs' : 'regular'} conf={conf} data={data} clinch={clinch} championship={championship.data} playoffView={playoffView} picture={picture} />
    </>}
    <Calibration season={data.season} />
  </>
}
