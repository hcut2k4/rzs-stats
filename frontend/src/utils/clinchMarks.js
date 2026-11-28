import { badgeStatusColumn } from './exportTable'

export const CLINCH_TIP = 'Guaranteed under Madden 27\'s tiebreak rules for every possible result of the remaining games, including ties. No badge means it isn\'t settled yet.'
const GOAL_LABELS = { oneSeed: 'No. 1 seed', division: 'division', playoffs: 'playoffs' }
const CLINCHED_GOALS = ['oneSeed', 'division', 'playoffs']
const ELIMINATED_GOALS = ['playoffs', 'division', 'oneSeed']
const markerText = (goal, state) => state === 'clinched' ? `Clinched ${GOAL_LABELS[goal]}` : `Eliminated from the ${GOAL_LABELS[goal]}`

export function clinchTexts(markers) {
  if (!markers) return []
  const clinched = CLINCHED_GOALS.find(goal => markers[goal] === 'clinched')
  const eliminated = ELIMINATED_GOALS.find(goal => markers[goal] === 'eliminated')
  return [clinched && markerText(clinched, 'clinched'), eliminated && !(eliminated === 'oneSeed' && clinched) && markerText(eliminated, 'eliminated')].filter(Boolean)
}
export function clinchIcons(markers) {
  if (!markers) return []
  if (markers.playoffs === 'eliminated') return [{ goal: 'playoffs', state: 'eliminated', text: markerText('playoffs', 'eliminated') }]
  const clinched = CLINCHED_GOALS.find(goal => markers[goal] === 'clinched')
  const eliminated = ELIMINATED_GOALS.find(goal => markers[goal] === 'eliminated')
  return [clinched && { goal: clinched, state: 'clinched', text: markerText(clinched, 'clinched') }, eliminated && { goal: eliminated, state: 'eliminated', text: markerText(eliminated, 'eliminated') }].filter(Boolean)
}

const badge = 'M5 1.5h6a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3v-7a3 3 0 0 1 3-3Z'
const crown = 'M2 4l3 3 3-5 3 5 3-3-2 9H4Z'
const numeral = 'M7 5l2-1v8M7 12h4'
const slash = { d: 'M1 15L15 1', stroke: true, role: 'muted', strokeWidth: 2 }
export const CLINCH_PATHS = {
  playoffs: {
    clinched: [{ d: 'M3 8l3 3 7-7', stroke: true, role: 'good' }],
    eliminated: [{ d: 'M4 4l8 8M12 4l-8 8', stroke: true, role: 'bad' }],
  },
  division: {
    clinched: [{ d: crown, fill: true, stroke: true, role: 'good' }],
    eliminated: [{ d: crown, stroke: true, role: 'muted' }, slash],
  },
  oneSeed: {
    clinched: [{ d: badge, fill: true, stroke: true, role: 'good' }, { d: numeral, stroke: true, role: 'bg' }],
    eliminated: [{ d: badge, stroke: true, role: 'muted' }, { d: numeral, stroke: true, role: 'muted' }, slash],
  },
}
export const CLINCH_LEGEND = [
  { mark: { goal: 'playoffs', state: 'clinched' }, label: 'Playoffs' },
  { mark: { goal: 'division', state: 'clinched' }, label: 'Division' },
  { mark: { goal: 'oneSeed', state: 'clinched' }, label: 'No. 1 seed' },
  { mark: { goal: 'oneSeed', state: 'eliminated' }, label: 'Slashed = out' },
  { mark: { goal: 'playoffs', state: 'eliminated' }, label: 'Eliminated' },
]
export const CLINCH_NOTE = 'Clinch symbols: check = clinched playoff spot; crown = division; 1 = No. 1 seed; slashed = eliminated from that goal; red cross = eliminated from the playoffs. Proven under Madden 27 tiebreak rules.'

export function clinchExportSpec(spec, marks) {
  const badges = (row, i) => marks(row, i).map(mark => ({ ...mark, kind: 'mark' }))
  const hasMarks = spec.rows.some((row, i) => marks(row, i).length)
  return {
    ...spec,
    context: [...(spec.context ?? []), ...(hasMarks ? [{ kind: 'legend', items: CLINCH_LEGEND }] : [])],
    notes: [...(spec.notes ?? []), ...(hasMarks ? [CLINCH_NOTE] : [])],
    cols: spec.cols.flatMap(col => col.label === 'Team' ? [
      { ...col, badges },
      ...(hasMarks ? [badgeStatusColumn({ label: 'Clinch status', desc: `${CLINCH_NOTE} ${CLINCH_TIP}`, badges })] : []),
    ] : [col]),
  }
}
