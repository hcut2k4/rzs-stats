import { useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { buildBrackets, BRACKET_ROUNDS, seedChanges } from './bracketUtils'
import ClinchBadge, { teamMarker, clinchIcons } from './ClinchBadge'
import { CLINCH_LEGEND, CLINCH_NOTE } from '../../utils/clinchMarks'
import { seasonNumber, seasonLabel } from '../../utils/seasons'
import { recordText } from '../../utils/teamProfile'
import { TeamLogo } from '../TeamLogo'
import { leagueLogoUrl } from '../../utils/teamLogo'
import { bracketPanel } from './bracketImage'
import InfoTip from '../InfoTip'
import ExportMenu from '../ExportMenu'

export const INFERRED_TIP = 'Actual playoff matchups constrain this seed, but the games cannot settle its exact position. The seeding engine chooses among the consistent possibilities.'
export const INFERRED_LEGEND = '* Seed inferred: the playoff games cannot settle this seed, so Madden-engine order was used.'
export function SeedSource({ row }) {
  return row.seedSource === 'inferred' ? '*' : null
}
export function InferredSeedLegend() {
  return <p className="text-xs text-muted"><InfoTip text={INFERRED_TIP}>{INFERRED_LEGEND}</InfoTip></p>
}

export function bracketExportSpec(models, data, clinch, changes, scenario, api, fieldChanges = '') {
  const marks = slot => scenario || data.nextWeek == null || !slot.team ? [] : clinchIcons(teamMarker(clinch, slot.team.teamId))
  const spec = exportSpec(models, data, clinch, changes, scenario, api, fieldChanges)
  return { ...spec, image: { width: 1240, draw: (ctx, width) => bracketPanel(ctx, width, models, { scenario, changes, marks }) } }
}

function exportSpec(models, data, clinch, changes, scenario, api, fieldChanges) {
  const rows = models.flatMap(m => [...m.rounds.flat(), ...(m.conference === 'AFC' ? [m.superBowl] : [])].map(match => ({ ...match, conference: match.round === 'SUPER_BOWL' ? '' : m.conference })))
  const slotText = s => s.type === 'team' ? `(${s.seed ?? '?'}${s.seedSource === 'inferred' ? '*' : ''}) ${s.team.abbrName} ${s.wins == null ? '' : recordText(s)}` : s.label
  const slots = r => [r.home, r.away]
  const spec = {
    name: scenario ? 'What-If playoff bracket' : 'Playoff bracket', qualifier: seasonLabel(data.season), rows,
    context: scenario ? [{ kind: 'summary', text: `${data.picked} of ${data.remaining} games picked · unpicked games are not counted in this bracket` }, { kind: 'summary', text: `Teams view probabilities simulate the unpicked games (${data.simulations.toLocaleString()} seasons).` }, ...(fieldChanges ? [{ kind: 'summary', text: `In / Out: ${fieldChanges}` }] : [])] : [],
    notes: rows.some(r => slots(r).some(s => s.seedSource === 'inferred')) ? [INFERRED_LEGEND] : [],
    guide: [
      { label: 'Matchups and Bye', desc: 'Wild Card pairs 2–7, 3–6 and 4–5. The No. 1 seed has a bye and hosts the lowest remaining seed in the Divisional round. The other two winners meet; the higher seed hosts the Conference final.' },
      { label: 'Super Bowl', desc: 'Home and Away are designations at a neutral site; they do not indicate higher or lower seed. Conference rounds use Higher seed and Lower seed.' },
      { label: 'Record', desc: 'Completed regular-season wins, losses and ties; scenario records add only your picked games.' },
      { label: 'Final result', desc: 'Final scores appear beside each team. The winner is bold; the loser is muted.' },
      { label: 'Seed source', desc: `Confirmed seeds agree across every bracket consistent with actual matchups. ${INFERRED_LEGEND} ${INFERRED_TIP}` },
      { label: 'Depends on scores', desc: 'Winners alone do not settle this seed; point differential or a coin toss can still change the order.' },
      { label: 'Tiebreak', desc: 'The info icon beside a team opens the reasons for its position.' },
      ...(scenario ? [{ label: 'Changes', desc: 'Arrows compare to Picture; NEW and OUT mark field changes; +BYE and −BYE mark No. 1 seed changes.' }] : data.nextWeek != null ? [{ label: 'Clinch icons', desc: 'Proven playoff, division and No. 1 seed status; the visible key explains each icon. Exported statuses identify their owner by team abbreviation.' }] : []),
    ],
    cols: [
      { label: 'Conference', desc: 'Conference, or blank for Super Bowl.', text: r => r.conference },
      { label: 'Round', desc: 'Playoff round.', text: r => BRACKET_ROUNDS.find(x => x.key === r.round).label },
      { label: 'Higher seed', desc: 'Home team, seed and record, or undetermined slot.', text: r => r.round === 'SUPER_BOWL' ? '' : slotText(r.home), logo: r => r.round === 'SUPER_BOWL' ? undefined : r.home.team?.abbrName },
      { label: 'Lower seed', desc: 'Away team, seed and record, or undetermined slot.', text: r => r.round === 'SUPER_BOWL' ? '' : slotText(r.away), logo: r => r.round === 'SUPER_BOWL' ? undefined : r.away.team?.abbrName },
      ...(rows.some(r => r.round === 'SUPER_BOWL') ? [
        { label: 'Home', desc: 'Super Bowl home designation at a neutral site, seed and record.', text: r => r.round === 'SUPER_BOWL' ? slotText(r.home) : '', logo: r => r.round === 'SUPER_BOWL' ? r.home.team?.abbrName : undefined },
        { label: 'Away', desc: 'Super Bowl away designation at a neutral site, seed and record.', text: r => r.round === 'SUPER_BOWL' ? slotText(r.away) : '', logo: r => r.round === 'SUPER_BOWL' ? r.away.team?.abbrName : undefined },
      ] : []),
      { label: 'Result', desc: 'Final score; blank for unfinished games.', text: r => r.final ? `${r.home.team.abbrName} ${r.homeScore}–${r.awayScore} ${r.away.team.abbrName}` : '' },
      { label: 'Bye', desc: 'No. 1 seed skips Wild Card.', text: r => r.round === 'DIVISIONAL' && r.home.seed === 1 ? `${r.home.team.abbrName}: Bye` : '' },
      ...(rows.some(r => r.round === 'SUPER_BOWL' && r.final) ? [{ label: 'Champion', desc: 'Super Bowl winner.', text: r => r.round === 'SUPER_BOWL' && r.final && r.homeScore !== r.awayScore ? `${(r.homeScore > r.awayScore ? r.home : r.away).team.abbrName}: Champion` : '' }] : []),
      { label: 'Seed source', desc: 'Engine, confirmed by actual matchups, or inferred.', text: r => slots(r).filter(s => s.team).map(s => `${s.team.abbrName}: ${s.seedSource}`).join('; ') },
      { label: 'Depends on scores', desc: 'Winners alone do not settle this seed.', text: r => slots(r).filter(s => s.dependsOnScores).map(s => `${s.team.abbrName}: Depends on scores`).join('; ') },
      { label: 'Tiebreak', desc: 'Reasons for the displayed seeds.', text: r => slots(r).flatMap(s => s.reasons ?? []).join(' ') },
      ...(scenario ? [{ label: 'In / Out', desc: 'Teams entering or leaving the field versus Picture.', text: r => r.round === 'SUPER_BOWL' ? fieldChanges : '' }, { label: 'Changes', desc: 'Seed and bye changes versus Picture.', text: r => slots(r).filter(s => s.team).map(s => `${s.team.abbrName}: ${(changes[s.team.teamId] ?? []).join(', ')}`).join('; ') }] : []),
    ], api: api ?? { path: scenario ? '/playoffs/simulate' : '/playoffs/picture', params: { season: data.season, rules: data.rules } },
  }
  if (spec.notes.length) spec.context.push({ kind: 'footnote', text: INFERRED_LEGEND })
  spec.cols = spec.cols.map(col => {
    const side = ['Higher seed', 'Home'].includes(col.label) ? 'home' : ['Lower seed', 'Away'].includes(col.label) ? 'away' : null
    if (!side) return col
    const wins = row => row.final && row[`${side}Score`] > row[`${side === 'home' ? 'away' : 'home'}Score`]
    return { ...col, tone: row => row.final && !wins(row) ? 'muted' : 'ink', weight: row => wins(row) ? 'bold' : 'normal' }
  })
  if (scenario || data.nextWeek == null) return spec
  const marks = slot => clinchIcons(teamMarker(clinch, slot.team?.teamId))
  if (!rows.some(row => slots(row).some(slot => marks(slot).length))) return spec
  return {
    ...spec, context: [...spec.context, { kind: 'legend', items: CLINCH_LEGEND }], notes: [...spec.notes, CLINCH_NOTE],
    cols: [...spec.cols.map(col => {
      const side = ['Higher seed', 'Home'].includes(col.label) ? 'home' : ['Lower seed', 'Away'].includes(col.label) ? 'away' : null
      return side ? { ...col, badges: row => col.text(row) ? marks(row[side]).map(mark => ({ ...mark, kind: 'mark' })) : [] } : col
    }), {
      label: 'Clinch status', desc: `Each status belongs to the named team. ${CLINCH_NOTE}`,
      text: row => slots(row).flatMap(slot => marks(slot).map(mark => `${slot.team.abbrName}: ${mark.text}`)).join('; '),
    }],
  }
}

const SIZES = {
  wide: { WILD_CARD: [64, 40, 'text-lg'], DIVISIONAL: [84, 48, 'text-xl'], CONFERENCE: [100, 52, 'text-2xl'], SUPER_BOWL: [116, 64, 'text-3xl'] },
  medium: { WILD_CARD: [64, 36, 'text-lg'], DIVISIONAL: [76, 44, 'text-xl'], CONFERENCE: [88, 48, 'text-xl'], SUPER_BOWL: [100, 56, 'text-2xl'] },
  narrow: { WILD_CARD: [60, 36, 'text-lg'], DIVISIONAL: [64, 40, 'text-lg'], CONFERENCE: [72, 44, 'text-xl'], SUPER_BOWL: [88, 52, 'text-2xl'] },
}
const PLACEHOLDER_TIPS = {
  'lowest remaining seed': 'Teams are reseeded after the Wild Card round: the No. 1 seed hosts the lowest-seeded team still alive.',
  'highest remaining winner': 'Teams are reseeded after the Wild Card round: the highest-seeded remaining Wild Card winner hosts this game.',
  'other Wild Card winner': 'Teams are reseeded after the Wild Card round: the other remaining Wild Card winner plays here.',
}
const GAP = 6
const ROUND_WIDTH = [0.92, 1, 1.08]
const OVERHEAD = { WILD_CARD: 92, DIVISIONAL: 102, CONFERENCE: 112, SUPER_BOWL: 118 }
const MATCH_GAP = 20

const HALO = 'dark:drop-shadow-[0_0_1.5px_rgba(255,255,255,0.7)]'
const Mark = ({ src, size, className = '' }) => <img src={src} alt="" width={size} height={size} style={{ width: size, height: size }} className={`object-contain shrink-0 ${HALO} ${className}`} onError={e => { e.target.style.visibility = 'hidden' }} />

function Trophy() {
  return <img src="/img/lombardi-trophy.png" alt="" width={36} height={106} className="h-[106px] w-auto drop-shadow-[0_2px_3px_rgba(0,0,0,0.25)]" />
}

const CONFERENCE_SOURCE = 'Filled by a Divisional winner: the two Divisional winners meet here and the higher seed hosts.'

function Placeholder({ slot, height, round }) {
  const [main, detail] = slot.label.split(' · ')
  if (!detail && round === 'CONFERENCE' && slot.type === 'matchup') return <div style={{ minHeight: height }} className="rounded border border-dashed border-line flex items-center justify-center px-2 text-center text-xs text-muted"><InfoTip text={CONFERENCE_SOURCE} label={`${main}: ${CONFERENCE_SOURCE}`}>{main}</InfoTip></div>
  return <div style={{ minHeight: height }} className="rounded border border-dashed border-line flex items-center justify-center px-2 text-center text-xs text-muted">
    {detail ? <InfoTip text={PLACEHOLDER_TIPS[detail] ?? detail} label={slot.label}>{main}</InfoTip> : main}
  </div>
}

function TeamCard({ slot, index, match, size, mirrored, season, clinch, changes, scenario }) {
  const [height, logo, text] = size
  if (!slot.team) return <div data-slot={index}><Placeholder slot={slot} height={height} round={match.round} /></div>
  const score = index ? match.awayScore : match.homeScore
  const other = index ? match.homeScore : match.awayScore
  const won = match.final && score > other
  const lost = match.final && score < other
  const eyebrow = slot.seed === 1 && match.round === 'DIVISIONAL' ? 'Bye' : won && match.round === 'SUPER_BOWL' ? 'Champion' : null
  const marks = changes[slot.team.teamId] ?? []
  return <div data-slot={index} style={{ minHeight: height }} className={`relative rounded border flex items-center gap-2 py-1.5 ${mirrored ? 'flex-row-reverse text-right pr-4 pl-2' : 'pl-4 pr-2'} ${lost ? 'bg-surface/50 border-line' : 'bg-bg border-line'} ${won ? 'border-ink/25' : ''}`}>
    {won && <span aria-hidden="true" className={`absolute inset-y-[-1px] w-[3px] bg-accent ${mirrored ? 'left-[-1px] rounded-l' : 'right-[-1px] rounded-r'}`} />}
    <span className={`absolute top-1 ${mirrored ? 'right-1.5' : 'left-1.5'} text-[11px] leading-none font-semibold text-muted num`}>{slot.seed ?? '—'}<SeedSource row={slot} /></span>
    <span className={`shrink-0 dark:drop-shadow-[0_0_1.5px_rgba(255,255,255,0.7)] ${lost ? 'opacity-35 grayscale' : ''}`}><TeamLogo abbr={slot.team.abbrName} size={logo} /></span>
    <div className="min-w-0 flex-1">
      {eyebrow && <div data-export-display={eyebrow.toUpperCase()} className="text-[10px] font-semibold uppercase tracking-[0.14em] text-accent leading-none mb-1">{eyebrow}</div>}
      <Link className={`block font-display font-bold uppercase leading-none tracking-wide hover:text-accent ${text}`} to={`/teams/${slot.team.abbrName}?season=${seasonNumber(season)}`}>{slot.team.abbrName}</Link>
      <div className={`flex items-center gap-1 mt-1 min-h-4 ${mirrored ? 'justify-end' : ''}`}>
        {slot.wins != null && <span className="text-[11px] text-muted num leading-none whitespace-nowrap">{recordText(slot)}</span>}
        {!scenario && <ClinchBadge markers={teamMarker(clinch, slot.team.teamId)} compact />}
        {slot.reasons?.length > 0 && <InfoTip text={slot.reasons.join(' ')} label={`Tiebreak for ${slot.team.abbrName}`}><span className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-rule text-[10px] font-semibold leading-none cursor-help">i</span></InfoTip>}
      </div>
      {marks.length > 0 && <div className={`flex flex-wrap gap-1 mt-1 ${mirrored ? 'justify-end' : ''}`}>{marks.map(mark => <span key={mark} className="text-[10px] leading-none px-1 py-0.5 rounded bg-surface border border-line font-semibold num whitespace-nowrap">{mark}</span>)}</div>}
      {slot.dependsOnScores && <div className={`flex mt-1 ${mirrored ? 'justify-end' : ''}`}><span className="text-[10px] leading-none px-1 py-0.5 rounded border border-line text-muted">Depends on scores</span></div>}
    </div>
    {match.final && <span className={`font-display font-bold num shrink-0 ${text} ${lost ? 'text-muted' : ''}`}>{score}</span>}
  </div>
}

const describe = s => s.team ? `(${s.seed ?? '?'}${s.seedSource === 'inferred' ? '*' : ''}) ${s.team.abbrName}` : s.label

function Matchup({ match, matchKey, size, mirrored, ...props }) {
  const round = BRACKET_ROUNDS.find(r => r.key === match.round).label
  return <li data-matchup={matchKey} aria-label={`${round}: ${describe(match.home)} vs ${describe(match.away)}`} className="relative flex flex-col min-w-0" style={{ gap: GAP }}>
    {[match.home, match.away].map((slot, i) => <TeamCard key={i} slot={slot} index={i} match={match} size={size} mirrored={mirrored} {...props} />)}
    <span aria-hidden="true" className={`absolute top-1/2 -translate-y-1/2 z-10 h-6 w-6 rounded-full border border-line bg-surface flex items-center justify-center font-display font-bold text-[11px] text-muted ${mirrored ? 'left-2' : 'right-2'}`}>VS</span>
  </li>
}

function RoundLabel({ round, conference, className = '' }) {
  const championship = round === 2
  return <h4 className={`flex flex-col items-center gap-1 text-center uppercase text-[11px] font-semibold tracking-[0.14em] text-muted ${className}`}>
    <Mark src={leagueLogoUrl(championship ? conference : 'NFL')} size={championship ? 28 : 26} />
    <span className="leading-none">{championship ? <><span className="sr-only">{conference} </span>Championship</> : BRACKET_ROUNDS[round].label}</span>
  </h4>
}

function ConferenceRounds({ model, layout, mirrored, sizes, body, ...props }) {
  const order = mirrored ? [2, 1, 0] : [0, 1, 2]
  if (layout === 'narrow') return <div className="space-y-5">
    {model.rounds.map((matches, r) => <div key={r}><RoundLabel round={r} conference={model.conference} className="mb-2" />
      <ul className="space-y-4">{matches.map((match, i) => <Matchup key={i} matchKey={`${r}-${i}`} match={match} size={sizes[BRACKET_ROUNDS[r].key]} {...props} />)}</ul></div>)}
  </div>
  return <div className={`grid gap-3 ${mirrored ? 'grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)_minmax(0,0.92fr)]' : 'grid-cols-[minmax(0,0.92fr)_minmax(0,1fr)_minmax(0,1.08fr)]'}`}>
    {order.map(r => <div key={r} className="min-w-0 flex flex-col">
      <RoundLabel round={r} conference={model.conference} className="h-11 mb-3" />
      <ul className="flex-1 flex flex-col justify-around" style={{ minHeight: body, gap: MATCH_GAP }}>{model.rounds[r].map((match, i) => <Matchup key={i} matchKey={`${r}-${i}`} match={match} size={sizes[BRACKET_ROUNDS[r].key]} mirrored={mirrored} {...props} />)}</ul>
    </div>)}
  </div>
}

function SuperBowl({ match, size, stretch, ...props }) {
  const label = `Super Bowl: ${describe(match.home)} vs ${describe(match.away)}`
  return <ul className={stretch ? 'flex-1 flex' : ''}><li aria-label={label} className={`w-full rounded-md border border-line bg-surface px-3 py-4 flex flex-col ${stretch ? 'justify-between' : 'gap-4'}`}>
    <TeamCard slot={match.home} index={0} match={match} size={size} {...props} />
    <div className="flex flex-col items-center gap-1.5 py-2"><Trophy /><h3 data-export-display="SUPER BOWL" className="font-display font-bold uppercase tracking-[0.2em] text-lg leading-none">Super Bowl</h3></div>
    <TeamCard slot={match.away} index={1} match={match} size={size} {...props} />
  </li></ul>
}

export default function Bracket({ data, clinch, baseline, scenario = false, api, legend = true }) {
  const container = useRef(null)
  const [width, setWidth] = useState(1200)
  const [active, setActive] = useState('AFC')
  useLayoutEffect(() => {
    const measured = container.current.getBoundingClientRect().width
    if (measured > 0) setWidth(measured)
    if (!globalThis.ResizeObserver) return
    const observer = new ResizeObserver(entries => setWidth(entries[0].contentRect.width))
    observer.observe(container.current)
    return () => observer.disconnect()
  }, [])
  const models = buildBrackets(data.conferences, data.playoffGames ?? [], scenario)
  const changes = scenario && baseline ? Object.assign({}, ...data.conferences.map(c => seedChanges(baseline.conferences.find(b => b.name === c.name)?.seeds, c.scenarioSeeds ?? c.seeds ?? []))) : {}
  const wide = width >= 1100
  const narrow = width < 520
  const layout = wide ? 'wide' : narrow ? 'narrow' : 'medium'
  const fr = (width - 48) / 7.25
  const unit = wide ? fr - 8 : narrow ? width : Math.min(230, (width - 24) / 3)
  const columnFor = (round, r) => round === 'SUPER_BOWL' ? (wide ? fr * 1.25 - 24 : Math.min(320, width) - 24) : narrow ? width : unit * ROUND_WIDTH[r]
  const sizes = Object.fromEntries(Object.entries(SIZES[layout]).map(([round, [h, logo, text]], r) => [round, [h + (scenario && round !== 'SUPER_BOWL' ? 18 : 0), Math.max(28, Math.min(logo, Math.floor(columnFor(round, r) - OVERHEAD[round]))), text]]))
  const body = 3 * (2 * sizes.WILD_CARD[0] + GAP) + 2 * MATCH_GAP
  const sb = models.find(m => m.conference === 'AFC')?.superBowl ?? models[0]?.superBowl
  const fieldChanges = [...(baseline?.conferences ?? []).flatMap(c => c.seeds), ...data.conferences.flatMap(c => c.scenarioSeeds ?? c.seeds ?? [])].filter((r, i, all) => all.findIndex(s => s.team.teamId === r.team.teamId) === i).filter(r => changes[r.team.teamId]?.some(m => m === 'NEW' || m === 'OUT')).map(r => `${r.team.abbrName} ${changes[r.team.teamId].includes('NEW') ? 'IN' : 'OUT'}`).join(' · ')
  const props = { season: data.season, clinch: data.nextWeek != null ? clinch : null, changes, scenario }
  const spec = bracketExportSpec(models, data, clinch, changes, scenario, api ?? { path: '/playoffs/picture', params: { season: data.season, rules: data.rules } }, fieldChanges)
  const conference = (m, mirrored) => <section key={m.conference} aria-label={`${m.conference} bracket`} className="min-w-0">
    <h3 className="flex items-center justify-center gap-2 font-display uppercase font-bold text-2xl tracking-wide leading-none h-9 mb-3"><Mark src={leagueLogoUrl(m.conference)} size={34} />{m.conference}</h3>
    <ConferenceRounds model={m} layout={layout} mirrored={mirrored} sizes={sizes} body={body} {...props} />
  </section>
  const superBowl = sb && <section aria-label="Super Bowl" className={wide ? 'min-w-0 flex flex-col' : 'w-full max-w-xs mx-auto'}>
    {wide && <div className="h-9 mb-3" />}{wide && <div className="h-11 mb-3" />}
    <SuperBowl match={sb} size={sizes.SUPER_BOWL} stretch={wide} {...props} />
  </section>
  const visible = models.filter(m => !narrow || m.conference === active)
  return <div ref={container} className="min-w-0 space-y-4" data-bracket-layout={layout}>
    <div className="flex flex-wrap justify-between items-center gap-2"><h2 className="font-display uppercase font-bold text-xl">Playoff bracket</h2><ExportMenu spec={spec} /></div>
    {narrow && <div className="inline-flex border border-line rounded overflow-hidden" role="group" aria-label="Bracket conference">{models.map(m => <button key={m.conference} aria-pressed={active === m.conference} className={`px-3 py-1 text-sm ${active === m.conference ? 'bg-ink text-bg' : ''}`} onClick={() => setActive(m.conference)}>{m.conference}</button>)}</div>}
    {wide
      ? <div className="grid grid-cols-[minmax(0,3fr)_minmax(0,1.25fr)_minmax(0,3fr)] gap-x-6">{visible[0] && conference(visible[0], false)}{superBowl}{visible[1] && conference(visible[1], true)}</div>
      : <div className="space-y-8">{visible.map(m => <div key={m.conference} className={narrow ? '' : 'max-w-[700px] mx-auto'}>{conference(m, false)}</div>)}{superBowl}</div>}
    {legend && models.some(m => m.rounds.flat().some(match => [match.home, match.away].some(s => s.seedSource === 'inferred'))) && <InferredSeedLegend />}
    {scenario && fieldChanges && <p className="text-xs text-muted">In / Out: {fieldChanges}</p>}
  </div>
}
