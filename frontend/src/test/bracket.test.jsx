import { act, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import Bracket, { bracketExportSpec, INFERRED_LEGEND, INFERRED_TIP } from '../components/playoffs/Bracket'
import { buildBrackets, seedChanges } from '../components/playoffs/bracketUtils'
import { aiText, buildWorkbook, csvText } from '../utils/exportTable'
import { expectExportParity, recordingCanvas, semanticExportScope } from './exportParity'
import picture from './fixtures/playoffs/picture.json'
import simulate from './fixtures/playoffs/simulate.json'

it('renders all seven seeds with team links and seed asterisks and one inferred legend', () => {
  const data = structuredClone(picture)
  data.conferences.forEach(c => { c.seeds[0].seedSource = 'inferred' })
  render(<MemoryRouter><Bracket data={data} clinch={null} /></MemoryRouter>)
  for (const c of data.conferences) {
    const conference = screen.getByRole('region', { name: `${c.name} bracket` })
    for (const row of c.seeds) expect(within(conference).getByRole('link', { name: row.team.abbrName })).toHaveAttribute('href', `/teams/${row.team.abbrName}?season=105`)
    expect(within(conference).getAllByText('Bye')).toHaveLength(1)
    expect(within(conference).getAllByRole('listitem')).toHaveLength(6)
  }
  expect(screen.getAllByText('1*')).toHaveLength(2)
  expect(screen.getAllByText(INFERRED_LEGEND)).toHaveLength(1)
  expect(screen.getByText(INFERRED_LEGEND)).toHaveAccessibleDescription(INFERRED_TIP)
  expect(screen.getByText(INFERRED_LEGEND).closest('a, button')).toBeNull()
  expect(screen.queryByText('inferred', { exact: true })).not.toBeInTheDocument()
  expect(screen.getAllByRole('listitem')[0]).toHaveAccessibleName(/^Wild Card: \(2\) .+ vs \(7\) .+/)
})

it('uses a CSS circled i beside the team link for tiebreak explanations', () => {
  const data = structuredClone(picture)
  const row = data.conferences[0].seeds[1]
  row.reasons = ['A completed head-to-head game settles this seed.']
  render(<MemoryRouter><Bracket data={data} /></MemoryRouter>)
  const tip = screen.getByRole('button', { name: `Tiebreak for ${row.team.abbrName}` })
  expect(within(tip).getByText('i')).toHaveClass('inline-flex', 'h-4', 'w-4', 'items-center', 'justify-center', 'rounded-full', 'border', 'border-rule', 'text-[10px]', 'font-semibold', 'leading-none', 'cursor-help')
  expect(tip.closest('a')).toBeNull()
  expect(tip.closest('[data-slot]')).toContainElement(screen.getByRole('link', { name: row.team.abbrName }))
  expect(tip.closest('a')).toBeNull()
  expect(screen.queryByText('ⓘ')).not.toBeInTheDocument()
})

it('puts clinch icons on the record line under the abbreviation during the regular season', () => {
  const data = structuredClone(picture)
  data.nextWeek = 17
  const row = data.conferences[0].seeds[6]
  const clinch = { teams: [{ team: row.team, playoffs: 'clinched' }] }
  render(<MemoryRouter><Bracket data={data} clinch={clinch} /></MemoryRouter>)
  const link = screen.getByRole('link', { name: row.team.abbrName })
  const icon = screen.getByRole('button', { name: 'Clinched playoffs' })
  const meta = link.nextElementSibling
  expect(link).not.toContainElement(icon)
  expect(meta).toContainElement(icon)
  expect(meta.firstElementChild.textContent).toBe(`${row.wins}-${row.losses}${row.ties ? `-${row.ties}` : ''}`)
  expect(meta.textContent).toContain('Clinched playoffs')
})

it.each([null, undefined])('omits clinch icons and export marks after the regular season (nextWeek %s)', nextWeek => {
  const data = { ...structuredClone(picture), nextWeek }
  const clinch = { teams: [{ team: data.conferences[0].seeds[0].team, playoffs: 'clinched' }] }
  render(<MemoryRouter><Bracket data={data} clinch={clinch} /></MemoryRouter>)
  expect(screen.queryByRole('button', { name: 'Clinched playoffs' })).not.toBeInTheDocument()
  const spec = bracketExportSpec(buildBrackets(data.conferences), data, clinch, {}, false)
  expect(spec.legend).toBeUndefined()
  expect(spec.cols.some(c => c.badges || c.label === 'Clinch status')).toBe(false)
  expect(spec.guide.some(c => c.label === 'Clinch icons')).toBe(false)
  for (const text of [csvText(spec), aiText(spec), JSON.stringify(buildWorkbook(spec))]) expect(text).not.toContain('Clinched playoffs')
})

it('omits inferred seed marks and the legend when every seed is confirmed or engine ordered', () => {
  const data = structuredClone(picture)
  data.conferences.forEach(c => c.seeds.forEach((r, i) => { r.seedSource = i ? 'confirmed' : 'engine' }))
  render(<MemoryRouter><Bracket data={data} /></MemoryRouter>)
  expect(screen.queryByText(INFERRED_LEGEND)).not.toBeInTheDocument()
  expect(screen.queryByText(/^\d\*$/)).not.toBeInTheDocument()
  const spec = bracketExportSpec(buildBrackets(data.conferences), data, null, {}, false)
  expect(spec.notes).not.toContain(INFERRED_LEGEND)
})

it('retains inferred seed asterisks and their legend in export metadata', () => {
  const data = structuredClone(picture)
  data.conferences[0].seeds[1].seedSource = 'inferred'
  const spec = bracketExportSpec(buildBrackets(data.conferences), data, null, {}, false)
  expect(spec.notes.filter(note => note === INFERRED_LEGEND)).toHaveLength(1)
  expect(spec.guide.find(c => c.label === 'Seed source').desc).toContain(INFERRED_LEGEND)
  expect(spec.cols.find(c => c.label === 'Higher seed').text(spec.rows[0])).toContain('(2*)')
  for (const text of [csvText(spec), aiText(spec), JSON.stringify(buildWorkbook(spec))]) {
    expect(text).toContain('(2*)')
    expect(text).toContain('inferred')
  }
})
it('updates scenario seeds and displays changes without clinch badges', () => {
  const data = { ...structuredClone(picture), picked: 0, remaining: 12, simulations: 100 }
  const scenario = { ...structuredClone(picture), picked: 0, remaining: 12, simulations: 100 }
  scenario.conferences.forEach(c => { c.scenarioSeeds = c.seeds.map(r => ({ ...r })) })
  const rows = scenario.conferences[0].scenarioSeeds
  ;[rows[0].seed, rows[1].seed] = [2, 1]
  rows[1].dependsOnScores = true
  const view = render(<MemoryRouter><Bracket data={data} baseline={picture} scenario /></MemoryRouter>)
  expect(screen.queryByText('+BYE')).not.toBeInTheDocument()
  view.rerender(<MemoryRouter><Bracket data={scenario} baseline={picture} scenario /></MemoryRouter>)
  expect(screen.getByText('+BYE')).toBeInTheDocument()
  expect(screen.getByText('−BYE')).toBeInTheDocument()
  expect(screen.getByText('Depends on scores')).toBeInTheDocument()
  expect(screen.queryByLabelText('Clinch key')).not.toBeInTheDocument()
})
it('retains clinch icons, sources, score dependence, seed changes and field exits in exports', () => {
  const data = structuredClone(picture)
  data.conferences[0].seeds[0].seedSource = 'inferred'
  data.conferences[0].seeds[0].dependsOnScores = true
  const models = buildBrackets(data.conferences)
  const team = data.conferences[0].seeds[0].team
  const clinch = { teams: [{ team, playoffs: 'clinched' }] }
  const spec = bracketExportSpec(models, data, clinch, {}, false)
  const teamCol = spec.cols.find(c => c.label === 'Higher seed')
  expect(spec.rows.some(r => teamCol.badges(r).length)).toBe(true)
  for (const text of [csvText(spec), aiText(spec), JSON.stringify(buildWorkbook(spec))]) {
    expect(text).toContain('inferred')
    expect(text).toContain('Depends on scores')
    expect(text).toContain('Clinched playoffs')
  }
  const changed = { ...structuredClone(data), picked: 1, remaining: 12, simulations: 100 }
  changed.conferences.forEach(c => { c.scenarioSeeds = c.seeds.map(r => ({ ...r })) })
  changed.conferences[0].scenarioSeeds[0].seed = 2
  changed.conferences[0].scenarioSeeds[1].seed = 1
  const changes = seedChanges(data.conferences[0].seeds, changed.conferences[0].scenarioSeeds)
  const scenarioSpec = bracketExportSpec(buildBrackets(changed.conferences, [], true), changed, null, changes, true, undefined, 'BUF OUT · NYJ IN')
  expect(scenarioSpec.cols.some(c => c.label === 'Clinch status')).toBe(false)
  for (const text of [csvText(scenarioSpec), aiText(scenarioSpec), JSON.stringify(buildWorkbook(scenarioSpec))]) {
    expect(text).toContain('+BYE')
    expect(text).toContain('↓ from #1')
    expect(text).toContain('BUF OUT · NYJ IN')
  }
})

it('keeps the What-If panel width in the medium layout and only phones in the narrow one', () => {
  const observers = []
  vi.stubGlobal('ResizeObserver', class { constructor(callback) { this.callback = callback } observe(element) { observers.push({ element, callback: this.callback }) } unobserve() {} disconnect() {} })
  const { container } = render(<MemoryRouter><Bracket data={picture} clinch={null} /></MemoryRouter>)
  for (const [width, layout] of [[1200, 'wide'], [585, 'medium'], [343, 'narrow']]) {
    act(() => observers.find(o => o.element.hasAttribute('data-bracket-layout')).callback([{ contentRect: { width } }]))
    expect(container.querySelector('[data-bracket-layout]')).toHaveAttribute('data-bracket-layout', layout)
  }
  vi.unstubAllGlobals()
})

it('keeps each exported clinch status attached to its participant in every format', () => {
  const data = { ...structuredClone(picture), nextWeek: 17 }
  const marked = data.conferences[0].seeds[1].team
  const unmarked = data.conferences[0].seeds[6].team
  const spec = bracketExportSpec(buildBrackets(data.conferences), data, { teams: [{ team: marked, playoffs: 'clinched' }] }, {}, false)
  const row = spec.rows.find(r => r.home.team?.teamId === marked.teamId && r.away.team?.teamId === unmarked.teamId)
  const status = spec.cols.find(c => c.label === 'Clinch status')
  expect(status.text(row)).toBe(`${marked.abbrName}: Clinched playoffs`)
  expect(status.imageHidden).not.toBe(true)
  expect(spec.cols.find(c => c.label === 'Higher seed').badges(row)).toMatchObject([{ text: 'Clinched playoffs' }])
  expect(spec.cols.find(c => c.label === 'Lower seed').badges(row)).toEqual([])
  expect(spec.guide.find(c => c.label === 'Clinch icons').desc).toContain('team abbreviation')
  for (const text of [csvText(spec), aiText(spec), JSON.stringify(buildWorkbook(spec))]) {
    expect(text).toContain(`${marked.abbrName}: Clinched playoffs`)
    expect(text).not.toContain(`${unmarked.abbrName}: Clinched playoffs`)
  }
})

it('exports Super Bowl participants by neutral-site home and away designation', () => {
  const data = structuredClone(picture)
  const home = data.conferences[0].seeds[4].team
  const away = data.conferences[1].seeds[0].team
  const games = [{ round: 'SUPER_BOWL', home, away, final: false }]
  const spec = bracketExportSpec(buildBrackets(data.conferences, games), data, null, {}, false)
  const row = spec.rows.find(r => r.round === 'SUPER_BOWL')
  expect(spec.cols.find(c => c.label === 'Home').text(row)).toContain(home.abbrName)
  expect(spec.cols.find(c => c.label === 'Away').text(row)).toContain(away.abbrName)
  expect(spec.cols.find(c => c.label === 'Higher seed').text(row)).toBe('')
  expect(spec.cols.find(c => c.label === 'Lower seed').text(row)).toBe('')
  expect(spec.guide.find(c => c.label === 'Super Bowl').desc).toContain('neutral site')
  for (const text of [csvText(spec), aiText(spec), JSON.stringify(buildWorkbook(spec))]) {
    expect(text).toContain('Home')
    expect(text).toContain('Away')
  }
})

it.each([false, true])('exports the complete bracket meaning including every participant and footer (scenario=%s)', async scenario => {
  const data = structuredClone(picture)
  data.nextWeek = 17
  data.picked = 1
  data.remaining = 12
  data.simulations = 100
  const first = data.conferences[0].seeds[1]
  first.seedSource = 'inferred'
  first.dependsOnScores = true
  first.reasons = ['Head-to-head settles this spot.']
  const baseline = structuredClone(picture)
  if (scenario) {
    data.conferences.forEach(c => { c.scenarioSeeds = structuredClone(c.seeds) })
    const seeds = data.conferences[0].scenarioSeeds
    ;[seeds[0].seed, seeds[1].seed] = [2, 1]
    seeds[6] = { ...seeds[6], team: data.conferences[0].hunt[0].team }
  }
  const clinch = { teams: [{ team: first.team, playoffs: 'clinched' }] }
  const { container } = render(<MemoryRouter><Bracket data={data} baseline={baseline} clinch={clinch} scenario={scenario} /></MemoryRouter>)
  const changes = scenario ? Object.assign({}, ...data.conferences.map(c => seedChanges(baseline.conferences.find(b => b.name === c.name).seeds, c.scenarioSeeds))) : {}
  const field = scenario ? `${baseline.conferences[0].seeds[6].team.abbrName} OUT · ${data.conferences[0].hunt[0].team.abbrName} IN` : ''
  const spec = bracketExportSpec(buildBrackets(data.conferences, [], scenario), data, clinch, changes, scenario, undefined, field)
  const scope = semanticExportScope(container, text => /^[1-7]\*?$/.test(text) ? [`(${text})`] : [text])
  await expectExportParity({ surface: 'playoff-bracket', container, spec, scope })
  const col = spec.cols.find(c => c.label === 'Higher seed')
  expect(spec.rows.some(r => col.text(r).includes('*'))).toBe(true)
  if (!scenario) expect(spec.rows.some(r => col.badges(r).some(b => b.text === 'Clinched playoffs'))).toBe(true)
})

it('exports completed scores and emphasizes the winner while muting the loser', () => {
  const data = structuredClone(picture)
  const [home, away] = [data.conferences[0].seeds[1].team, data.conferences[0].seeds[6].team]
  const games = [{ round: 'WILD_CARD', conference: 'AFC', home, away, final: true, homeScore: 17, awayScore: 24 }]
  const spec = bracketExportSpec(buildBrackets(data.conferences, games), data, null, {}, false)
  const row = spec.rows.find(r => r.home.team?.teamId === home.teamId)
  expect(spec.cols.find(c => c.label === 'Higher seed').tone(row)).toBe('muted')
  expect(spec.cols.find(c => c.label === 'Lower seed').weight(row)).toBe('bold')
  expect(csvText(spec)).toContain(`${home.abbrName} 17–24 ${away.abbrName}`)
})

it('exports the Super Bowl champion that the bracket shows', () => {
  const data = structuredClone(picture)
  const afc = data.conferences.find(c => c.name === 'AFC').seeds[0].team
  const nfc = data.conferences.find(c => c.name === 'NFC').seeds[0].team
  data.nextWeek = null
  data.playoffGames = [{ round: 'SUPER_BOWL', conference: null, home: afc, away: nfc, homeScore: 31, awayScore: 28, final: true }]
  render(<MemoryRouter><Bracket data={data} clinch={null} /></MemoryRouter>)
  expect(screen.getByText('Champion')).toBeInTheDocument()
  const spec = bracketExportSpec(buildBrackets(data.conferences, data.playoffGames), data, null, {}, false)
  const col = spec.cols.find(c => c.label === 'Champion')
  expect(spec.rows.map(r => col.text(r)).filter(Boolean)).toEqual([`${afc.abbrName}: Champion`])
})

it('keeps the Super Bowl reachable by heading and explains undetermined conference-final slots', () => {
  render(<MemoryRouter><Bracket data={picture} clinch={null} /></MemoryRouter>)
  expect(screen.getByRole('heading', { name: 'Super Bowl' })).toBeInTheDocument()
  expect(screen.getAllByRole('button', { name: /Filled by a Divisional winner/ })).toHaveLength(4)
})

it('lays What-If change badges in the card flow so they never cover the team', () => {
  const data = structuredClone(simulate)
  const baseline = structuredClone(picture)
  const conference = data.conferences[0]
  const [first, second] = conference.scenarioSeeds
  conference.scenarioSeeds = [{ ...second, seed: 1 }, { ...first, seed: 2 }, ...conference.scenarioSeeds.slice(2)]
  render(<MemoryRouter><Bracket data={data} baseline={baseline} scenario /></MemoryRouter>)
  for (const badge of [screen.getByText('−BYE'), screen.getByText('+BYE')]) expect(badge.closest('.absolute')).toBeNull()
})
it('draws What-If change badges above Depends on scores in the PNG, as on screen', async () => {
  const data = structuredClone(simulate)
  const conference = data.conferences[0]
  const [first, second] = conference.scenarioSeeds
  conference.scenarioSeeds = [{ ...second, seed: 1, dependsOnScores: true }, { ...first, seed: 2 }, ...conference.scenarioSeeds.slice(2)]
  const changes = seedChanges(picture.conferences[0].seeds, conference.scenarioSeeds)
  const spec = bracketExportSpec(buildBrackets(data.conferences, [], true), data, null, changes, true)
  const ctx = recordingCanvas()
  const panel = await spec.image.draw(ctx, spec.image.width)
  panel.draw(ctx)
  const y = text => ctx.log.find(call => call.type === 'text' && call.text === text).y
  expect(y('+BYE')).toBeLessThan(y('Depends on scores'))
})
