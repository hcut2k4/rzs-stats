import { getPlayoffClinch } from '../../api/client'
import { useLoad } from '../../utils/useLoad'
import { formatOdds } from '../../utils/playoffOdds'
import InfoTip from '../InfoTip'
import { CLINCH_TIP, CLINCH_PATHS, CLINCH_LEGEND, clinchIcons, clinchTexts } from '../../utils/clinchMarks'

export { CLINCH_TIP, clinchIcons, clinchTexts } from '../../utils/clinchMarks'
export function useClinch(season, rules) {
  return useLoad(season == null ? null : `playoffs-clinch-${season}-${rules}`, async () => getPlayoffClinch(season, 'madden')).data
}
export const teamMarker = (data, teamId) => data?.teams?.find(r => r.team.teamId === teamId)
export const markerValue = (p, marker) => marker === 'clinched' ? 1 : marker === 'eliminated' ? 0 : p
// For sorting only: proven results rank beyond any simulated chance, which can itself reach 1 or 0.
export const markerSort = (p, marker) => marker === 'clinched' ? 2 : marker === 'eliminated' ? -1 : p
export function markerOdds(p, marker) {
  return formatOdds(markerValue(p, marker), marker === 'clinched' || marker === 'eliminated')
}
export function ClinchIcon({ goal, state }) {
  const out = state === 'eliminated'
  return <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className={out ? goal === 'playoffs' ? 'shrink-0 text-bad' : 'shrink-0 text-muted' : 'shrink-0 text-good'}>
    {CLINCH_PATHS[goal][state].map((path, i) => <path key={i} d={path.d} fill={path.fill ? 'currentColor' : 'none'} stroke={path.stroke ? 'currentColor' : 'none'} strokeWidth={path.strokeWidth} className={{ good: 'text-good', muted: 'text-muted', bad: 'text-bad', bg: 'text-bg' }[path.role]} />)}
  </svg>
}

export function ClinchKey() {
  return <div aria-label="Clinch key" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
    {CLINCH_LEGEND.map(({ mark, label }) => <span key={label} className="inline-flex items-center gap-1"><ClinchIcon {...mark} />{label}</span>)}
  </div>
}

export default function ClinchBadge({ markers, compact = false }) {
  if (compact) {
    const icons = clinchIcons(markers)
    return icons.length ? <span className="inline-flex items-center gap-1 whitespace-nowrap">{icons.map(icon => <InfoTip key={icon.text} className="!border-b-0" descriptionInPlace text={`${icon.text}. ${CLINCH_TIP}`} label={icon.text}><span className="inline-flex items-center"><ClinchIcon {...icon} /></span></InfoTip>)}</span> : null
  }
  const badges = clinchTexts(markers)
  if (!markers) return null
  return <span className="inline-flex gap-1 flex-wrap">{badges.map(text => <InfoTip key={text} text={CLINCH_TIP}><span className="text-xs rounded border border-line px-1.5 py-0.5">{text}</span></InfoTip>)}</span>
}
