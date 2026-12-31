import { badgeStatusColumn } from '../../utils/exportTable'
import { playoffOutlookImage } from './images'
import ExportMenu from '../ExportMenu'
import { Link } from 'react-router-dom'
import PlayoffError from '../playoffs/PlayoffError'
import ClinchBadge, { teamMarker, markerOdds, markerValue, clinchTexts } from '../playoffs/ClinchBadge'
import { getPlayoffOdds, getPlayoffPicture, getPlayoffLeverage, getPlayoffChampionship, getPlayoffOddsHistory, getPlayoffClinch } from '../../api/client'
import { usePlayoffLoad } from '../../utils/usePlayoffLoad'
import { GOALS, formatOdds, probShade, chanceShade, swingShade, swingPoints } from '../../utils/playoffOdds'
import { seasonLabel } from '../../utils/seasons'
import { ordinal, recordText } from '../../utils/teamProfile'
import { weekName } from '../../utils/playoffRounds'
import { isPlayoffView } from '../../utils/playoffView'
import { SeedBar } from '../playoffs/SeedBar'
import SeedLegend from '../playoffs/SeedLegend'
import { TeamLogo } from '../TeamLogo'
import PlayoffDataTable from './PlayoffDataTable'
import PlayoffMomentum, { snapshotLabel } from './PlayoffMomentum'
import Section from './Section'

const STAGES = [['playoffs', 'Make playoffs'], ['round2', 'Reach round 2'], ['conferenceFinal', 'Conference final'], ['final', 'Super Bowl'], ['champion', 'Champion']]

export default function PlayoffOutlook({ teamId, team, season, nextWeek }) {
  const odds = usePlayoffLoad(`playoffs-odds-${season}-madden`, () => getPlayoffOdds(season, 'madden'))
  const row = odds.data?.conferences?.flatMap(c => c.teams).find(r => r.team.teamId === teamId)
  const picture = usePlayoffLoad(row ? `playoffs-picture-${season}-madden` : null, () => getPlayoffPicture(season, 'madden'))
  const playoffView = isPlayoffView(picture.data)
  const week = playoffView ? null : (odds.data ? odds.data.nextWeek : nextWeek)
  const leverage = usePlayoffLoad(row && week != null ? `playoffs-leverage-${season}-madden-${week}` : null, () => getPlayoffLeverage(season, week, 'madden'))
  const championship = usePlayoffLoad(row ? `playoffs-championship-${season}-madden` : null, () => getPlayoffChampionship(season, 'madden'))
  const history = usePlayoffLoad(row ? `playoffs-history-${season}` : null, () => getPlayoffOddsHistory(season))
  const clinch = usePlayoffLoad(row ? `playoffs-clinch-${season}-madden` : null, () => getPlayoffClinch(season, 'madden'))
  if (odds.error?.response?.status === 404 || odds.error?.status === 404) return null
  if (odds.error) return <Section id="playoff-outlook" title="Playoff outlook"><PlayoffError error={odds.error} retry={odds.retry}>Playoff probability unavailable.</PlayoffError></Section>
  if (!row) return null
  const markers = teamMarker(clinch.data, teamId)
  const probability = markerValue(row.odds.playoffs, markers?.playoffs)
  const title = championship.data?.teams?.find(r => r.team.teamId === teamId)
  const standing = picture.data?.conferences?.flatMap(c => [...c.seeds, ...c.hunt]).find(r => r.team.teamId === teamId)
  const finished = odds.data.nextWeek === null
  const proven = finished || !!markers?.playoffs
  const eliminated = markers?.playoffs === 'eliminated'
  const stage = key => {
    if (title?.proven?.includes(key)) return { p: title[key], proven: true }
    if (key === 'playoffs') return { p: markerValue(title?.playoffs ?? row.odds.playoffs, markers?.playoffs), proven }
    return { p: title && eliminated ? 0 : title?.[key], proven: eliminated }
  }
  const makePlayoffs = stage('playoffs')
  const status = standing ? standing.seed ? `${ordinal(standing.seed)} seed (${standing.divisionWinner ? 'division winner' : 'wild card'})` : `${playoffView ? 'Missed the playoffs' : 'Outside the field'} (rank ${standing.rank})` : null
  const game = leverage.data?.games?.find(g => g.teams.some(t => t.team.teamId === teamId))
  const next = game?.teams.find(t => t.team.teamId === teamId)
  const opp = next && (next.side === 'home' ? game.away : game.home)
  const rank = game ? [...leverage.data.games].sort((a, b) => b.importance.playoffs - a.importance.playoffs).findIndex(g => g.gameId === game.gameId) + 1 : null
  const role = standing ? standing.seed ? ` and currently a ${standing.divisionWinner ? 'division winner' : 'wild card'}` : ' and outside the playoff field' : ''
  const story = playoffView
    ? (standing?.seed ? `Finished ${recordText(row)} as the ${ordinal(standing.seed)} seed (${standing.divisionWinner ? 'division winner' : 'wild card'}).`
      : (standing || eliminated) ? `Finished ${recordText(row)} and missed the playoffs.`
      : `Finished ${recordText(row)} in the regular season.`)
    : markers?.playoffs === 'eliminated' ? `${recordText(row)} and eliminated from the playoffs.`
      : markers?.playoffs === 'clinched' ? `${recordText(row)}${role}${role ? '; they have' : ' and have'} clinched a playoff spot.`
      : `${recordText(row)}${role}${next ? `; a win over ${opp.displayName} in ${weekName(week)} gives them a ${markerOdds(next.ifWin.playoffs, markers?.playoffs)} playoff probability, while a loss leaves ${markerOdds(next.ifLoss.playoffs, markers?.playoffs)}` : finished ? ' at the end of the regular season' : ` with a ${markerOdds(row.odds.playoffs, markers?.playoffs)} playoff probability`}.`
  const points = (history.data?.snapshots ?? []).slice().sort((a, b) => (a.week ?? Infinity) - (b.week ?? Infinity)).map(s => ({ week: s.week, p: s.teams.find(r => r.team.teamId === teamId)?.playoffs })).filter(s => s.p != null)
  const rows = GOALS.map(g => ({ ...g, current: g.value === 'playoffs' ? makePlayoffs.p : markerValue(row.odds[g.value], markers?.[g.value]), proven: g.value === 'playoffs' ? makePlayoffs.proven : undefined, marker: markers?.[g.value], ...(next ? { loss: markerValue(next.ifLoss[g.value], markers?.[g.value]), win: markerValue(next.ifWin[g.value], markers?.[g.value]), swing: swingPoints(next, g.value) } : {}) }))
  if (title) rows.push(...STAGES.slice(1).map(([value, label]) => ({ value, label, current: stage(value).p, proven: stage(value).proven })))
  const cols = [
    { label: 'Goal', desc: 'Postseason outcome.', text: r => r.label },
    ...[['current', 'Current'], ...(next ? [['loss', 'If lose'], ['win', 'If win']] : [])].map(([key, label]) => ({ label, desc: `${label} probability.`, text: r => formatOdds(r[key], (key === 'current' && r.proven) || !!r.marker), value: r => r[key], z: '0%', color: r => (r.value === 'playoffs' ? probShade : chanceShade)(r[key]) })),
    ...(next ? [{ label: 'Swing', desc: 'Win minus loss probability, in percentage points.', text: r => r.swing == null ? '—' : `${Math.round(r.swing)} pp`, value: r => r.swing, z: '0" pp"', color: r => swingShade(r.swing) }] : []),
  ]
  const spec = { name: `${row.team.displayName} playoff outlook`, qualifier: seasonLabel(odds.data.season), description: 'Current postseason probabilities and next-game scenarios when available.', rows, cols,
    image: playoffOutlookImage({ team: team ?? row.team, probability, probabilityText: formatOdds(probability, proven), badges: clinchTexts(markers), status, statusPrefix: playoffView ? (standing?.seed ? 'Final seed: ' : 'Final standing: ') : (finished ? 'Final seed: ' : 'If the season ended today: '), finished, playoffView, story, stages: STAGES.map(([key, label]) => ({ label, ...stage(key) })), seedOdds: row.seedOdds, points, next, opp, week, rank, markers }),
    api: { path: '/playoffs/odds', params: { season: odds.data.season, rules: odds.data.rules }, fields: { Current: 'odds.playoffs, odds.division, odds.oneSeed; championship teams[].round2, conferenceFinal, final, champion' }, note: `This team only. Title stages: GET /api/playoffs/championship?season=${odds.data.season}&rules=madden. ${next ? `Scenarios: GET /api/playoffs/leverage?season=${leverage.data.season}&week=${leverage.data.week}&rules=madden; ifWin, ifLoss; swing=(ifWin-ifLoss)×100.` : 'No next-game scenarios available.'}` } }
  const tableSpec = { ...spec }
  spec.guide = cols
  const badges = () => clinchTexts(markers).map(text => ({ kind: 'chip', text, tone: text.startsWith('Clinched') ? 'good' : 'muted' }))
  const jump = points.length < 2 ? null : points.slice(1).reduce((best, p, i) => {
    const change = p.p - points[i].p
    return Math.abs(change) > Math.abs(best.change) ? { index: i + 1, change } : best
  }, { index: 1, change: points[1].p - points[0].p })
  const jumpText = jump ? `Biggest weekly jump: ${jump.change >= 0 ? '+' : ''}${Math.round(jump.change * 100)} pp · ${snapshotLabel(points[jump.index].week)}` : ''
  const statusPrefix = playoffView ? (standing?.seed ? 'Final seed: ' : 'Final standing: ') : (finished ? 'Final seed: ' : 'If the season ended today: ')
  const statusText = status ? `${statusPrefix}${status}` : ''
  spec.context = [{ kind: 'summary', imageHidden: true, text: story }, { kind: 'summary', imageHidden: true, text: statusText },
    ...(!playoffView ? [{ kind: 'legend', imageHidden: true, text: 'Division winners 1 2 3 4 · Wild cards 5 6 7' }] : []),
    ...(jump ? [{ kind: 'summary', imageHidden: true, text: jumpText }] : []),
    ...(next ? [{ kind: 'summary', imageHidden: true, text: `Next game · ${weekName(week)}` }, { kind: 'summary', imageHidden: true, text: `${next.side === 'home' ? 'vs' : '@'} ${opp.displayName}` }, { kind: 'summary', imageHidden: true, text: `${ordinal(rank)} biggest game this week` }] : []),
  ]
  const teamLevel = col => ({ ...col, text: (r, i) => i === 0 ? col.text(r, i) : '', ...(col.value ? { value: (r, i) => i === 0 ? col.value(r, i) : null } : {}) })
  spec.cols = [
    { ...cols[0], badges }, ...cols.slice(1),
    ...[
      badgeStatusColumn({ label: 'Clinch status', desc: 'Proven clinch and elimination badges.', badges }),
      { label: 'Current seed/status', desc: 'Current or final playoff position.', text: () => statusText },
      ...(!playoffView ? [
        ...row.seedOdds.map((p, i) => ({ label: `Seed ${i + 1}`, desc: 'Probability of this final seed.', text: () => formatOdds(p, finished || eliminated), value: () => p, z: '0%' })),
        { label: 'Out', desc: 'Probability of missing the playoffs.', text: () => formatOdds(1 - probability, proven), value: () => 1 - probability, z: '0%' },
      ] : []),
      { label: 'Title funnel: Make playoffs', desc: 'Playoff probability in the title funnel.', text: () => formatOdds(makePlayoffs.p, makePlayoffs.proven), value: () => makePlayoffs.p, z: '0%' },
      { label: 'Weekly jump', desc: 'Largest weekly probability change in percentage points.', text: () => jump ? `${Math.round(jump.change * 100)} pp` : '—', value: () => jump ? jump.change * 100 : null, z: '+0.0" pp";-0.0" pp";0.0" pp"' },
      ...points.map(p => ({ label: `Momentum ${snapshotLabel(p.week)}`, desc: 'Saved playoff probability.', text: () => formatOdds(p.p), value: () => p.p, z: '0%' })),
      ...(next ? [
        { label: 'Next game', desc: 'Week, opponent and home/away site.', text: () => `Next game · ${weekName(week)} · ${next.side === 'home' ? 'vs' : '@'} ${opp.displayName}` },
        { label: 'Game importance rank', desc: 'Rank by playoff swing this week.', text: () => `${ordinal(rank)} biggest game this week`, value: () => rank, z: '0' },
      ] : []),
    ].map(teamLevel),
  ]
  return <Section id="playoff-outlook" title="Playoff outlook" kicker="Postseason chances" actions={<ExportMenu spec={spec} />} className="rounded-lg border border-line p-4 sm:p-5 bg-surface" >
    <div className="h-1 rounded-full mb-5" style={{ background: 'var(--team-c)' }} />
    {[picture, leverage, championship, history, clinch].filter(load => load.error).map((load, i) => <PlayoffError key={i} error={load.error} retry={load.retry}>Playoff data unavailable.</PlayoffError>)}
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <div className="min-w-0">
        {!playoffView && <div className="relative w-40 h-40 mx-auto mb-3">
          <svg viewBox="0 0 160 160" className="w-full h-full -rotate-90" role="img" aria-label={`Playoff probability ${formatOdds(probability, proven)}`}>
            <circle cx="80" cy="80" r="68" fill="none" className="stroke-line" strokeWidth="12" />
            <circle data-testid="playoff-gauge" cx="80" cy="80" r="68" fill="none" stroke={probShade(probability) ?? 'rgb(var(--muted))'} strokeWidth="12" strokeLinecap="round" pathLength="100" strokeDasharray={`${probability * 100} 100`} />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center"><strong className="font-display text-4xl num">{formatOdds(probability, proven)}</strong><span className="text-xs text-muted">Playoff probability</span></div>
        </div>}
        <ClinchBadge markers={markers} />
        {status && <p className="text-sm mt-2">{statusPrefix}<strong>{status}</strong></p>}
        <p className="text-sm text-muted mt-3 leading-relaxed">{story}</p>
      </div>
      <div className="min-w-0 lg:border-x border-line lg:px-5">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted mb-3">Road to the title</h3>
        <div className="space-y-2" aria-label="Title probability funnel">{STAGES.map(([key, label]) => {
          const s = stage(key), p = s.p
          return <div key={key}><div className="flex justify-between gap-2 text-xs mb-1"><span>{label}</span><strong className="num">{formatOdds(p, s.proven)}</strong></div><div className="h-4 rounded bg-bg border border-line overflow-hidden"><div className="h-full rounded-r" style={{ width: `${(p ?? 0) * 100}%`, background: (key === 'playoffs' ? probShade : chanceShade)(p) }} /></div></div>
        })}</div>
        {!playoffView && <>
          <SeedLegend />
          <div className="relative"><SeedBar seedOdds={row.seedOdds} size="100%" /><span role="img" aria-label={`Out: ${formatOdds(1 - probability, proven)}`} className="pointer-events-none absolute right-0 top-0 h-3 rounded-r bg-muted/30" style={{ width: `${(1 - probability) * 100}%` }} /></div>
          <p className="text-xs text-muted mt-1">Out: {formatOdds(1 - probability, proven)}</p>
        </>}
      </div>
      <div className="min-w-0 space-y-4">
        <PlayoffMomentum points={points} />
        {next && <div className="border border-line rounded p-3">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">Next game · {weekName(week)}</h3>
          <p className="flex items-center gap-2 text-sm font-semibold mt-2"><TeamLogo abbr={opp.abbrName} size={20} />{next.side === 'home' ? 'vs' : '@'} {opp.displayName}</p>
          <div className="grid grid-cols-2 gap-2 mt-2 text-sm num">
            <span className="rounded px-2 py-1" style={{ background: probShade(markerValue(next.ifWin.playoffs, markers?.playoffs)) }}>Win → {markerOdds(next.ifWin.playoffs, markers?.playoffs)} ▲</span>
            <span className="rounded px-2 py-1" style={{ background: probShade(markerValue(next.ifLoss.playoffs, markers?.playoffs)) }}>Lose → {markerOdds(next.ifLoss.playoffs, markers?.playoffs)} ▼</span>
          </div><p className="text-xs text-muted mt-2">{ordinal(rank)} biggest game this week</p>
        </div>}
        <div className="text-sm space-y-2">{playoffView ? <Link className="block text-accent hover:underline" to={`/playoffs?season=${season}`}>Playoff bracket →</Link> : <Link className="block text-accent hover:underline" to={`/playoffs/${row.team.abbrName}?season=${season}`}>Path to the playoffs →</Link>}<Link className="block text-accent hover:underline" to={`/playoffs?tab=probability&season=${season}`}>All playoff probabilities →</Link></div>
      </div>
    </div>
    <details className="mt-5 border-t border-line pt-3"><summary className="cursor-pointer text-sm font-semibold">Show data</summary>
      <div className="mt-3 space-y-4"><PlayoffDataTable title="Playoff outlook" spec={tableSpec} />
        {!playoffView && <PlayoffDataTable title="Seed distribution data" spec={{ name: `${row.team.displayName} seed distribution`, qualifier: seasonLabel(odds.data.season), rows: [...row.seedOdds.map((p, i) => ({ label: `Seed ${i + 1}`, p })), { label: 'Out', p: 1 - probability }], cols: [{ label: 'Seed', desc: 'Final playoff seed, or outside the field.', text: r => r.label }, { label: 'Chance', desc: 'Probability of finishing in this position.', text: r => formatOdds(r.p, finished || eliminated || (r.label === 'Out' && proven)), value: r => r.p, z: '0%', color: r => chanceShade(r.p) }], api: { path: '/playoffs/odds', params: { season: odds.data.season, rules: odds.data.rules }, fields: { Chance: 'seedOdds; Out = 1 - odds.playoffs' } } }} />}
        {points.length > 0 && <PlayoffDataTable title="Playoff outlook history data" spec={{ name: `${row.team.displayName} playoff probability history`, qualifier: seasonLabel(odds.data.season), rows: points, cols: [{ label: 'Week', desc: 'Saved snapshot week.', text: r => snapshotLabel(r.week), sort: r => r.week ?? Infinity }, { label: row.team.abbrName, desc: 'Playoff probability.', text: r => formatOdds(r.p), value: r => r.p, z: '0%', color: r => probShade(r.p) }], api: { path: '/playoffs/odds/history', params: { season: history.data.season }, fields: { Week: 'snapshots[].week', Probability: 'snapshots[].teams[].playoffs' } } }} />}
      </div>
    </details>
  </Section>
}
