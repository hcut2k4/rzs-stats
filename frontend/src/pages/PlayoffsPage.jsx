import Bracket, { SeedSource, InferredSeedLegend, INFERRED_LEGEND } from '../components/playoffs/Bracket'
import { Fragment, useEffect } from 'react'
import { SortTh, useSorter } from '../components/SortTh'
import { probShade } from '../utils/playoffOdds'
import WhatIfTab from '../components/playoffs/WhatIfTab'
import ClinchBadge, { teamMarker, markerOdds, markerValue, markerSort, clinchIcons, ClinchKey } from '../components/playoffs/ClinchBadge'
import { clinchExportSpec } from '../utils/clinchMarks'
import OddsTab from '../components/playoffs/OddsTab'
import LeverageTab from '../components/playoffs/LeverageTab'
import SeedsTab from '../components/playoffs/SeedsTab'
import { Link, useSearchParams } from 'react-router-dom'
import { getPlayoffClinch, getPlayoffPicture, getSeasons } from '../api/client'
import PageHeader from '../components/PageHeader'
import Tabs from '../components/Tabs'
import InfoTip from '../components/InfoTip'
import ExportMenu from '../components/ExportMenu'
import { TeamLogo } from '../components/TeamLogo'
import { useLoad } from '../utils/useLoad'
import { usePlayoffLoad } from '../utils/usePlayoffLoad'
import { seasonLabel, seasonNumber } from '../utils/seasons'
import { weekName, playoffRoundText } from '../utils/playoffRounds'
import { isPlayoffView } from '../utils/playoffView'
import { recordText } from '../utils/teamProfile'

const TABS = [{ value: 'picture', label: 'Picture' }, { value: 'seeds', label: 'Seeds' }, { value: 'probability', label: 'Probability' }, { value: 'leverage', label: 'Leverage' }, { value: 'whatif', label: 'What-If' }]
const isOut = row => row.seed == null && row.markers?.playoffs === 'eliminated'
const status = (row, hasClinch, playoffView) => row.seed != null ? row.divisionWinner ? playoffView ? 'Division winner' : 'Division leader' : 'Wild card' : playoffView ? 'Missed playoffs' : !hasClinch ? 'Outside the field' : isOut(row) ? 'Eliminated' : 'In the hunt'
const tiebreakBadges = r => r.reasons.length ? [{ kind: 'chip', text: 'i' }] : []
const oddsText = row => row.odds?.playoffs == null ? '' : markerOdds(row.odds.playoffs, row.markers?.playoffs)

function pictureLabel(data, past) {
  if (isPlayoffView(data)) return `${seasonLabel(data.season)} · ${playoffRoundText(data.playoffGames, past)}`
  const progress = data.throughWeek == null ? ' · No games played yet' : ` after ${weekName(data.throughWeek)}`
  return `If the season ended today · ${seasonLabel(data.season)}${progress}${data.nextWeek == null && data.throughWeek != null ? ' · Regular season complete' : ''}`
}

function Conference({ conference, data, clinch, past }) {
  const hasClinch = clinch != null
  const playoffView = isPlayoffView(data)
  const label = playoffView ? `${pictureLabel(data, past)} · Final regular-season seeds` : pictureLabel(data)
  const positionTip = playoffView ? 'Division winner, wild card, or missed the playoffs.' : 'Division leader, wild card, in the hunt, eliminated, or outside the field when clinch status is unavailable.'
  const sorter = useSorter({ key: 'seed', asc: true })
  const rows = sorter.apply([...conference.seeds, ...conference.hunt].map(r => ({ ...r, markers: teamMarker(clinch, r.team.teamId) })), {
    seed: r => (r.seed ?? r.rank) + (isOut(r) ? 100 : 0), team: r => r.team.displayName,
    record: r => (r.wins + (r.ties ?? 0) / 2) / (r.wins + r.losses + (r.ties ?? 0) || 1),
    position: r => status(r, hasClinch, playoffView), playoffs: r => markerSort(r.odds?.playoffs, r.markers?.playoffs), reasons: r => r.reasons.join(' '),
  })
  const showHunt = sorter.sort.key === 'seed' && sorter.sort.asc
  const hasOdds = !playoffView && rows.some(row => row.odds != null)
  const headers = [
    ['seed', 'Seed', 'Conference seed; teams outside the field show a dash.'],
    ['team', 'Team', 'Team and proven clinch or elimination status.'],
    ['record', 'Record', 'Completed regular-season record; sorts by winning percentage.'],
    ['position', 'Position', positionTip],
    ...(hasOdds ? [['playoffs', 'Playoff probability', 'Chance of making the playoffs. Green is high; red is low.']] : []),
    ['reasons', 'Tiebreak', 'Why a tiebreak determined this position.'],
  ]
  const spec = clinchExportSpec({
    name: `Playoffs — ${conference.name}`,
    qualifier: label,
    description: 'Playoff seeds, then every other team in the hunt or eliminated, using completed regular-season games only and end-of-season tiebreakers.',
    rows,
    context: [{ kind: 'summary', text: label }, ...(rows.some(r => r.seedSource === 'inferred') ? [{ kind: 'footnote', text: INFERRED_LEGEND }] : [])],
    notes: rows.some(r => r.seedSource === 'inferred') ? [INFERRED_LEGEND] : [],
    guide: headers.map(([, label, desc]) => ({ label, desc })),
    cols: [
      { label: 'Seed', desc: 'Playoff seed, 1–7; empty for teams outside the field.', text: r => String(r.seed ?? ''), image: { text: r => `${r.seed ?? '—'}${r.seedSource === 'inferred' ? '*' : ''}` }, value: r => r.seed ?? null, z: '0', tone: () => 'muted' },
      { label: 'Rank', desc: 'Conference position, including teams outside the playoff field.', text: r => String(r.seed ?? r.rank), value: r => r.seed ?? r.rank, z: '0', imageHidden: true },
      { label: 'Team', desc: 'Team name.', text: r => r.team.displayName, logo: r => r.team.abbrName, weight: () => 'bold' },
      { label: 'Seed source', desc: 'Engine, confirmed by actual playoff matchups, or inferred when matchups leave ambiguity.', text: r => r.seed == null ? '' : r.seedSource ?? 'engine' },
      { label: 'Record', desc: 'Completed regular-season wins, losses and ties.', text: recordText },
      { label: 'Position', desc: positionTip, text: r => status(r, hasClinch, playoffView), tone: () => 'muted' },
      { label: 'Tiebreak', desc: 'Reasons a tiebreak determined this position.', text: r => r.reasons.join(' '), image: { text: () => '' }, badges: tiebreakBadges },
      ...(hasOdds ? [{ label: 'Playoff probability', desc: 'Chance of making the playoffs, rounded to a whole percent.', text: oddsText, value: r => markerValue(r.odds?.playoffs, r.markers?.playoffs), z: '0%', color: r => probShade(markerValue(r.odds?.playoffs, r.markers?.playoffs)) }] : []),
    ],
    api: {
      path: '/playoffs/picture', params: { season: data.season, rules: data.rules },
      note: `Only ${conference.name}; sorted by ${sorter.sort.key} ${sorter.sort.asc ? 'ascending' : 'descending'}.`,
      fields: { Seed: 'seeds[].seed; empty for hunt[]', Rank: 'seed or rank', Team: 'team.displayName', Record: 'wins-losses[-ties]', Position: 'seed, divisionWinner and clinch markers', Tiebreak: 'reasons joined as sentences', ...(hasOdds ? { 'Playoff probability': 'odds.playoffs × 100, whole percent; absent means empty' } : {}) },
    },
  }, r => clinchIcons(r.markers))
  return <section aria-label={conference.name} className="min-w-0">
    <div className="flex items-center justify-between flex-wrap gap-2 mb-2">
      <h2 className="font-display font-bold uppercase text-xl leading-none">{conference.name}</h2><ExportMenu spec={spec} />
    </div>
    <div className="overflow-x-auto border-y border-rule whitespace-nowrap"><table className="w-full text-sm num" aria-label={`${conference.name} playoff picture`}>
      <thead><tr className="border-b border-rule">{headers.map(([key, label, tip]) => <SortTh key={key} sortKey={key} tip={tip} state={sorter.sort} onSort={sorter.click} className={['seed', 'record', 'playoffs'].includes(key) ? 'text-right' : ''}>{label}</SortTh>)}</tr></thead>
      <tbody>{rows.map((row, i) => <Fragment key={row.team.teamId}>
        {showHunt && row.seed == null && (i === 0 || status(rows[i - 1], hasClinch, playoffView) !== status(row, hasClinch, playoffView)) && <tr><th colSpan={headers.length} className="text-left px-2 py-1 border-y border-rule bg-surface text-xs uppercase tracking-wide">{status(row, hasClinch, playoffView)}</th></tr>}
        <tr className={`border-t border-line ${i % 2 ? 'bg-surface' : 'bg-bg'}`}>
          <td className="px-2 py-1.5 num text-muted">{row.seed ?? '—'}<SeedSource row={row} /></td>
          <td className="px-2 py-1.5"><span className="inline-flex items-center gap-1.5"><TeamLogo abbr={row.team.abbrName} size={20} /><Link to={`/teams/${row.team.abbrName}?season=${seasonNumber(data.season)}`} className="font-semibold hover:text-accent hover:underline">{row.team.displayName}</Link><ClinchBadge markers={row.markers} compact /></span></td>
          <td className="px-2 num text-right">{recordText(row)}</td>
          <td className="px-2 text-xs text-muted">{status(row, hasClinch, playoffView)}</td>
          {hasOdds && <td className="px-2 text-right num" style={{ background: probShade(markerValue(row.odds?.playoffs, row.markers?.playoffs)) }}>{oddsText(row) || '—'}</td>}
          <td className="px-2 text-center">{row.reasons.length > 0 ? <InfoTip text={row.reasons.join(' ')} label={`Tiebreak for ${row.team.displayName}`}><span className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-rule text-[10px] font-semibold leading-none cursor-help">i</span></InfoTip> : '—'}</td>
        </tr>
      </Fragment>)}</tbody>
    </table></div>
  </section>
}

export default function PlayoffsPage() {
  const [params, setParams] = useSearchParams()
  const rules = 'madden'
  const seasons = useLoad('seasons', getSeasons)
  const requestedSeason = params.get('season')
  const season = requestedSeason != null && seasons.data?.includes(Number(requestedSeason))
    ? Number(requestedSeason) : seasons.data?.at(-1)
  const picture = useLoad(season == null ? null : `playoffs-picture-${season}-${rules}`, () => getPlayoffPicture(season, 'madden'))
  const data = picture.data
  const playoffView = isPlayoffView(data)
  const past = season != null && seasons.data?.length > 0 && season !== seasons.data.at(-1)
  const visibleTabs = playoffView ? TABS.filter(t => t.value === 'picture' || t.value === 'probability') : TABS
  const requestedTab = params.get('tab') === 'odds' ? 'probability' : params.get('tab')
  const tab = visibleTabs.some(t => t.value === requestedTab) ? requestedTab : 'picture'
  useEffect(() => {
    if (params.get('tab') === tab && !params.has('rules')) return
    setParams(prev => {
      const next = new URLSearchParams(prev)
      next.set('tab', tab)
      next.delete('rules')
      return next
    }, { replace: true })
  }, [params, tab, rules, setParams])
  const updateParam = (key, value) => setParams(prev => {
    const next = new URLSearchParams(prev)
    next.set(key, value)
    return next
  }, { replace: true })
  const clinchLoad = usePlayoffLoad(season == null ? null : `playoffs-clinch-${season}-${rules}`, () => getPlayoffClinch(season, 'madden'))
  const clinch = clinchLoad.data
  const hasRows = data?.conferences.some(c => c.seeds.length || c.hunt.length)
  const qualifier = tab === 'picture'
    ? (data ? pictureLabel(data, past) : 'If the season ended today')
    : tab === 'seeds'
      ? 'Which seeds each team can still get'
      : tab === 'probability'
        ? (playoffView ? pictureLabel(data, past) : 'Chances of reaching the postseason')
        : tab === 'whatif' ? 'Pick results and explore playoff scenarios' : 'What a win or loss changes'
  const showConferences = data?.throughWeek != null && hasRows
  const conferences = showConferences && <>
    {data.conferences.some(c => [...c.seeds, ...c.hunt].some(r => clinchIcons(teamMarker(clinch, r.team.teamId)).length)) && <div className="mb-3"><ClinchKey /></div>}
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">{data.conferences.map(conference => <Conference key={conference.name} conference={conference} data={data} clinch={clinch} past={past} />)}</div>
    {data.conferences.some(c => c.seeds.some(r => r.seedSource === 'inferred')) && <div className="mt-3"><InferredSeedLegend /></div>}
  </>
  return (
    <div>
      <PageHeader title="Playoffs" qualifier={qualifier}>
        <select aria-label="Season" className="field" value={season ?? ''} onChange={e => updateParam('season', e.target.value)}>
          {(seasons.data ?? []).map(s => <option key={s} value={s}>{seasonLabel(s)}</option>)}
        </select>
        <InfoTip text="Seeds follow Madden 27's tiebreaker rules."><span className="text-xs text-muted">How seeds are decided</span></InfoTip>
      </PageHeader>
      <Tabs tabs={visibleTabs} value={tab} onChange={value => updateParam('tab', value)} />
      {tab === 'seeds' && season != null && picture.loading && <p className="text-muted">Loading…</p>}
      {tab === 'seeds' && season != null && !picture.loading && <SeedsTab picture={picture} clinch={clinchLoad} />}
      {tab === 'whatif' && season != null && !picture.loading && <WhatIfTab season={season} rules={rules} />}
      {tab === 'probability' && season != null && <OddsTab season={season} rules={rules} playoffView={playoffView} picture={data} />}
      {tab === 'leverage' && season != null && !picture.loading && <LeverageTab season={season} rules={rules} params={params} updateParam={updateParam} />}
      {tab !== 'picture' && seasons.loading && <p className="text-muted">Loading…</p>}
      {tab !== 'picture' && seasons.data?.length === 0 && <p className="text-muted">No playoff data available.</p>}
      {tab !== 'picture' && seasons.error && <p className="text-bad">Could not load seasons.</p>}
      {tab === 'picture' && <>
      {(seasons.error || picture.error) && <p className="text-bad">Could not load playoff picture. Try again in a moment.</p>}
      {(seasons.loading || picture.loading) && <p className="text-muted">Loading…</p>}
      {((seasons.data?.length === 0) || (data && (data.throughWeek == null || !hasRows))) && <p className="text-muted">No playoff picture yet. Completed regular-season games will appear here.</p>}
      {showConferences && playoffView && <div className="mb-10"><Bracket data={data} clinch={clinch} legend={false} /></div>}
      {conferences}
      {showConferences && !playoffView && <div className="mt-10"><Bracket data={data} clinch={clinch} legend={false} /></div>}
      </>}
    </div>
  )
}
