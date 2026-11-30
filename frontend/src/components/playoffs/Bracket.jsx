import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { buildBrackets, BRACKET_ROUNDS, seedChanges } from './bracketUtils'
import ClinchBadge, { teamMarker, clinchIcons } from './ClinchBadge'
import { CLINCH_LEGEND, CLINCH_NOTE } from '../../utils/clinchMarks'
import { seasonNumber, seasonLabel } from '../../utils/seasons'
import { recordText } from '../../utils/teamProfile'
import { TeamLogo } from '../TeamLogo'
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

function Matchup({ match, season, clinch, changes, scenario, matchKey }) {
  const round = BRACKET_ROUNDS.find(r => r.key === match.round).label
  const describe = s => s.team ? `(${s.seed ?? '?'}${s.seedSource === 'inferred' ? '*' : ''}) ${s.team.abbrName}` : s.label
  return <li data-matchup={matchKey} aria-label={`${round}: ${describe(match.home)} vs ${describe(match.away)}`} className="border border-line rounded bg-surface min-w-0 text-xs num relative">
    {[match.home, match.away].map((slot, i) => {
      if (!slot.team) return <div key={i} data-slot={i} className="border-b last:border-0 border-dashed border-line px-2 py-2 text-muted min-h-9">{slot.label}</div>
      const score = i ? match.awayScore : match.homeScore
      const won = match.final && score > (i ? match.homeScore : match.awayScore)
      return <div key={i} data-slot={i} className={`px-1.5 py-1 border-b last:border-0 border-line ${match.final && !won ? 'text-muted' : ''}`}>
        <div className="flex items-center gap-1 min-w-0"><span className="text-muted shrink-0">{slot.seed ?? '—'}<SeedSource row={slot} /></span><TeamLogo abbr={slot.team.abbrName} size={20} /><span className="inline-flex items-center gap-1.5 shrink-0"><Link className={`hover:underline ${won ? 'font-bold' : 'font-semibold'}`} to={`/teams/${slot.team.abbrName}?season=${seasonNumber(season)}`}>{slot.team.abbrName}</Link>{!scenario && <ClinchBadge markers={teamMarker(clinch, slot.team.teamId)} compact />}</span>
          {slot.reasons?.length > 0 && <InfoTip text={slot.reasons.join(' ')} label={`Tiebreak for ${slot.team.abbrName}`}><span className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-rule text-[10px] font-semibold leading-none cursor-help">i</span></InfoTip>}
          <span className="text-muted ml-auto whitespace-nowrap text-[10px]">{slot.wins == null ? '' : recordText(slot)}</span>{match.final && <b>{score}</b>}
        </div>
        <div className="flex flex-wrap items-center gap-1 empty:hidden mt-0.5">{slot.seed === 1 && match.round === 'DIVISIONAL' && <span className="border border-line rounded px-1">Bye</span>}{slot.dependsOnScores && <span className="border border-line rounded px-1 text-[10px]">Depends on scores</span>}</div>
        <div className="flex flex-wrap items-center gap-1 empty:hidden mt-0.5">{(changes[slot.team.teamId] ?? []).map(mark => <span key={mark} className="text-[10px] border border-line rounded px-1">{mark}</span>)}</div>
      </div>
    })}
  </li>
}

function ConferenceRounds({ model, narrow, mirrored, ...props }) {
  const root = useRef(null)
  const [paths, setPaths] = useState('')
  useLayoutEffect(() => {
    if (narrow) { setPaths(''); return }
    const measure = () => {
      const bounds = root.current.getBoundingClientRect()
      const lines = []
      model.rounds.slice(1).forEach((matches, r) => matches.forEach((match, i) => {
        const target = root.current.querySelector(`[data-matchup="${r + 1}-${i}"]`)
        if (!target) return
        ;[match.home, match.away].forEach((slot, s) => {
          const sourceIndex = model.rounds[r].findIndex(previous => slot.matchup === previous || (slot.team && [previous.home, previous.away].some(p => p.team?.teamId === slot.team.teamId)))
          if (sourceIndex < 0) return
          const source = root.current.querySelector(`[data-matchup="${r}-${sourceIndex}"]`).getBoundingClientRect()
          const dest = target.querySelector(`[data-slot="${s}"]`).getBoundingClientRect()
          const x1 = (mirrored ? source.left : source.right) - bounds.left
          const x2 = (mirrored ? dest.right : dest.left) - bounds.left
          const y1 = (source.top + source.bottom) / 2 - bounds.top
          const y2 = (dest.top + dest.bottom) / 2 - bounds.top
          const mid = (x1 + x2) / 2
          lines.push(`M${x1},${y1}H${mid}V${y2}H${x2}`)
        })
      }))
      setPaths(lines.join(' '))
    }
    measure()
    if (!globalThis.ResizeObserver) return
    const observer = new ResizeObserver(measure)
    observer.observe(root.current)
    return () => observer.disconnect()
  }, [model, narrow, mirrored])
  return <div ref={root} className={`relative ${narrow ? 'space-y-3' : `grid grid-cols-3 gap-3 ${mirrored ? '[direction:rtl]' : ''}`}`}>
    {!narrow && <svg aria-hidden="true" className="absolute inset-0 w-full h-full pointer-events-none text-muted opacity-40"><path d={paths} fill="none" stroke="currentColor" strokeWidth="1" /></svg>}
    {model.rounds.map((matches, r) => <div key={r} className="min-w-0 [direction:ltr]"><h4 className="uppercase text-[10px] tracking-wide text-muted mb-2">{BRACKET_ROUNDS[r].label}</h4><ul className={`flex flex-col justify-center gap-3 ${narrow ? '' : 'min-h-[290px]'}`}>{matches.map((match, i) => <Matchup key={i} matchKey={`${r}-${i}`} match={match} {...props} />)}</ul></div>)}
  </div>
}

export default function Bracket({ data, clinch, baseline, scenario = false, api }) {
  const container = useRef(null)
  const [width, setWidth] = useState(1200)
  const [active, setActive] = useState('AFC')
  useEffect(() => {
    if (!globalThis.ResizeObserver) return
    const observer = new ResizeObserver(entries => setWidth(entries[0].contentRect.width))
    observer.observe(container.current)
    return () => observer.disconnect()
  }, [])
  const models = buildBrackets(data.conferences, data.playoffGames ?? [], scenario)
  const changes = scenario && baseline ? Object.assign({}, ...data.conferences.map(c => seedChanges(baseline.conferences.find(b => b.name === c.name)?.seeds, c.scenarioSeeds ?? c.seeds ?? []))) : {}
  const wide = width >= 1100
  const narrow = width < 520
  const sb = models.find(m => m.conference === 'AFC')?.superBowl ?? models[0]?.superBowl
  const fieldChanges = [...(baseline?.conferences ?? []).flatMap(c => c.seeds), ...data.conferences.flatMap(c => c.scenarioSeeds ?? c.seeds ?? [])].filter((r, i, all) => all.findIndex(s => s.team.teamId === r.team.teamId) === i).filter(r => changes[r.team.teamId]?.some(m => m === 'NEW' || m === 'OUT')).map(r => `${r.team.abbrName} ${changes[r.team.teamId].includes('NEW') ? 'IN' : 'OUT'}`).join(' · ')
  const props = { season: data.season, clinch: data.nextWeek != null ? clinch : null, changes, scenario }
  const spec = bracketExportSpec(models, data, clinch, changes, scenario, api ?? { path: '/playoffs/picture', params: { season: data.season, rules: data.rules } }, fieldChanges)
  return <div ref={container} className="min-w-0 space-y-3" data-bracket-layout={wide ? 'wide' : narrow ? 'narrow' : 'medium'}>
    <div className="flex flex-wrap justify-between items-center gap-2"><h2 className="font-display uppercase font-bold text-xl">Playoff bracket</h2><ExportMenu spec={spec} /></div>
    {narrow && <div className="inline-flex border border-line rounded overflow-hidden" role="group" aria-label="Bracket conference">{models.map(m => <button key={m.conference} aria-pressed={active === m.conference} className={`px-3 py-1 text-sm ${active === m.conference ? 'bg-ink text-bg' : ''}`} onClick={() => setActive(m.conference)}>{m.conference}</button>)}</div>}
    <div className={wide ? 'grid grid-cols-[1fr_150px_1fr] items-center gap-3' : 'space-y-4'}>
      {models.filter(m => !narrow || m.conference === active).map((m, index) => <section key={m.conference} aria-label={`${m.conference} bracket`} className={`min-w-0 ${wide && index === 1 ? 'col-start-3 row-start-1' : ''}`}><h3 className="font-display uppercase font-bold text-lg mb-2">{m.conference}</h3><ConferenceRounds model={m} narrow={narrow} mirrored={wide && index === 1} {...props} /></section>)}
      {sb && <section aria-label="Super Bowl" className={wide ? 'col-start-2 row-start-1 min-w-0' : 'max-w-xs'}><h3 className="font-display uppercase font-bold text-lg mb-2">Super Bowl</h3><ul><Matchup match={sb} {...props} /></ul></section>}
    </div>
    {models.some(m => m.rounds.flat().some(match => [match.home, match.away].some(s => s.seedSource === 'inferred'))) && <InferredSeedLegend />}
    {scenario && fieldChanges && <p className="text-xs text-muted">In / Out: {fieldChanges}</p>}
  </div>
}
