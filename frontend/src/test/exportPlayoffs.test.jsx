import { render, screen, waitFor, within, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { vi } from 'vitest'
import PlayoffsPage from '../pages/PlayoffsPage'
import { clearLoadCache } from '../utils/useLoad'
import { expectExportParity, recordingCanvas } from './exportParity'
import { toRows, aiText, csvText, buildWorkbook } from '../utils/exportTable'
import { layoutTable } from '../utils/tableImage'
import { SEED_COLORS, probShade, swingShade, swingPoints } from '../utils/playoffOdds'
import * as client from '../api/client'
import picture from './fixtures/playoffs/picture.json'
import odds from './fixtures/playoffs/odds.json'
import championship from './fixtures/playoffs/championship.json'
import settledChampionship from './fixtures/playoffs/championship-preplayoff.json'
import calibration from './fixtures/playoffs/calibration.json'
import remaining from './fixtures/playoffs/remaining.json'
import scenario from './fixtures/playoffs/simulate.json'
import exact from './fixtures/playoffs/simulate-exact.json'
import leverage from './fixtures/playoffs/leverage.json'

vi.mock('../api/client')
const { specs } = vi.hoisted(() => ({ specs: new Map() }))
vi.mock('../components/ExportMenu', () => ({ default: ({ spec }) => { specs.set(spec.name, spec); return null } }))

beforeEach(() => {
  vi.resetAllMocks()
  clearLoadCache()
  specs.clear()
  client.getSeasons.mockResolvedValue([picture.season])
  client.getAvailableWeeks.mockResolvedValue([])
  client.getPlayoffClinch.mockResolvedValue({ teams: [
    { team: picture.conferences[0].seeds[0].team, playoffs: 'clinched', division: 'clinched', oneSeed: 'clinched' },
    { team: picture.conferences[0].hunt[0].team, playoffs: 'eliminated', division: 'eliminated', oneSeed: 'eliminated' },
  ] })
  client.getPlayoffPicture.mockResolvedValue(structuredClone(picture))
  client.getPlayoffOdds.mockResolvedValue(structuredClone(odds))
  client.getPlayoffChampionship.mockResolvedValue(structuredClone(championship))
  client.getPlayoffCalibration.mockResolvedValue(structuredClone(calibration))
  client.getPlayoffRemaining.mockResolvedValue(structuredClone(remaining))
  client.simulatePlayoffs.mockResolvedValue(structuredClone(scenario))
  client.getPlayoffLeverage.mockResolvedValue(structuredClone(leverage))
})

function mount(tab, query = '') {
  return render(<MemoryRouter initialEntries={[`/playoffs?view=table&tab=${tab}${query}`]}><PlayoffsPage /></MemoryRouter>)
}
const specFor = name => specs.get(name)
const contextText = spec => spec.context.map(block => block.text ?? block.items.map(item => item.label).join(' ')).join(' ')

it.each(['', '&conf=AFC', '&conf=NFC'])('exports seed bars, simulation counts and conference focus %s', async query => {
  client.getPlayoffChampionship.mockResolvedValue(structuredClone(query ? championship : settledChampionship))
  mount('probability', query)
  await screen.findAllByRole('table', { name: /playoff probability/ })
  await waitFor(() => expect(client.getPlayoffClinch).toHaveBeenCalled())
  for (const conference of odds.conferences.filter(c => !query || query.endsWith(c.name))) {
    const name = `${conference.name} playoff probability`
    await waitFor(() => expect(specFor(name)?.rows[0].title).toBeDefined())
    const spec = specFor(name)
    await expectExportParity({ surface: 'odds-conference', container: document.body, spec, scope: screen.getByRole('region', { name: `${conference.name} probability` }) })
    expect(spec.cols.find(c => c.label === 'Team').weight(spec.rows[0])).toBe('bold')
    const stack = spec.cols.find(col => col.stack)
    for (const row of spec.rows) {
      expect(stack.stack(row)).toEqual(Object.assign(row.seedOdds.map((value, i) => ({ value, color: SEED_COLORS[i] })), { text: false }))
      for (let i = 0; i < 7; i++) {
        const col = spec.cols.find(c => c.label === `Seed ${i + 1}`)
        expect(col.value(row)).toBe(row.seedOdds[i])
        expect(col.z).toBe('0%')
      }
    }
    expect(contextText(spec)).toContain(screen.getByText(/simulations · computed/).textContent)
    expect(contextText(spec)).toContain('Division winners 1 2 3 4 · Wild cards 5 6 7')
    const titleIndex = spec.cols.findIndex(col => col.label === 'Title')
    const titleCol = spec.cols[titleIndex]
    const workbook = buildWorkbook(spec)
    const titleCell = index => workbook.Sheets[workbook.SheetNames[0]][`${String.fromCharCode(65 + titleIndex)}${index + 2}`]
    const zeroIndex = spec.rows.findIndex(row => row.title.champion === 0 && row.title.proven.includes('champion') === !query)
    expect(zeroIndex).toBeGreaterThanOrEqual(0)
    const displayed = query ? '<1%' : '0%'
    expect(titleCol.text(spec.rows[zeroIndex])).toBe(displayed)
    expect(toRows(spec)[zeroIndex + 1][titleIndex]).toBe('0')
    expect(titleCell(zeroIndex)).toMatchObject({ v: 0, z: '0%' })
    expect(stack.barWidth).toBe(query ? 112 : 52)
    fireEvent.click(within(screen.getByRole('table', { name })).getByText('Record'))
    await expectExportParity({ surface: 'odds-conference', container: document.body, spec: specFor(name), scope: screen.getByRole('region', { name: `${conference.name} probability` }) })
  }
  expect([...specs.keys()].filter(name => name.endsWith('playoff probability'))).toHaveLength(query ? 1 : 2)
})

it('exports the full regular-season calibration explanation and Brier summary', async () => {
  mount('probability')
  await screen.findByText('How accurate are these probabilities?')
  await userEvent.click(screen.getByText('How accurate are these probabilities?'))
  const table = await screen.findByRole('table', { name: 'Calibration buckets' })
  const spec = specFor('Elo accuracy check')
  await expectExportParity({ surface: 'odds-calibration', container: document.body, spec, scope: table.closest('details') })
  expect(contextText(spec)).toContain('zero is perfect')
  expect(contextText(spec)).toContain('completed regular-season results')
  expect(contextText(spec)).toContain(`${calibration.games.toLocaleString()} games`)
})

it.each([true, false])('exports Picture tiebreaks, hunt positions, shaded odds and clinch icons (odds=%s)', async hasOdds => {
  const data = structuredClone(picture)
  data.conferences[0].seeds[0].reasons = ['Head-to-head winner.']
  if (!hasOdds) data.conferences.forEach(c => [...c.seeds, ...c.hunt].forEach(r => delete r.odds))
  client.getPlayoffPicture.mockResolvedValue(data)
  mount('picture', '&view=table')
  await screen.findByRole('table', { name: 'AFC playoff picture' })
  for (const conference of data.conferences) {
    const spec = specFor(`Playoffs — ${conference.name}`)
    await expectExportParity({ surface: 'playoff-picture', container: document.body, spec, scope: screen.getByRole('region', { name: conference.name }), ignore: [{ pattern: 'i', reason: 'The icon marks a tiebreak; the reason text is the Tiebreak column.' }] })
    expect(spec.rows.filter(r => r.seed == null).map(r => spec.cols.find(c => c.label === 'Position').text(r))).toEqual(spec.rows.filter(r => r.seed == null).map(r => r.markers?.playoffs === 'eliminated' ? 'Eliminated' : 'In the hunt'))
    expect(spec.cols.find(c => c.label === 'Team').weight(spec.rows[0])).toBe('bold')
    const tiebreak = spec.cols.find(c => c.label === 'Tiebreak')
    expect(tiebreak.badges(spec.rows[0])).toEqual(spec.rows[0].reasons.length ? [{ kind: 'chip', text: 'i' }] : [])
    expect(contextText(spec)).toContain('If the season ended today')
  }
})

const bothTables = names => {
  const scope = document.createElement('div')
  scope.append(...names.map(name => screen.getByRole('table', { name }).cloneNode(true)))
  return scope
}
const column = (spec, label) => spec.rows.map((row, i) => spec.cols.find(c => c.label === label).text(row, i))

it('exports both conferences of the Picture in one table, AFC first and each as sorted', async () => {
  mount('picture')
  await screen.findByRole('table', { name: 'AFC playoff picture' })
  fireEvent.click(within(screen.getByRole('table', { name: 'NFC playoff picture' })).getByText('Team'))
  const spec = specFor('Playoffs — Both conferences')
  const [afc, nfc] = ['AFC', 'NFC'].map(name => specFor(`Playoffs — ${name}`))
  expect(column(spec, 'Conference')).toEqual([...afc.rows.map(() => 'AFC'), ...nfc.rows.map(() => 'NFC')])
  expect(column(spec, 'Team')).toEqual([...column(afc, 'Team'), ...column(nfc, 'Team')])
  await expectExportParity({ surface: 'playoff-picture-combined', container: document.body, spec, scope: bothTables(['AFC playoff picture', 'NFC playoff picture']), ignore: [{ pattern: 'i', reason: 'The icon marks a tiebreak; the reason text is the Tiebreak column.' }] })
})

it('exports both conferences of Probability in one table, AFC first and each as sorted', async () => {
  mount('probability')
  await screen.findAllByRole('table', { name: /playoff probability/ })
  await waitFor(() => expect(specFor('Playoff probability — Both conferences')?.rows[0].title).toBeDefined())
  fireEvent.click(within(screen.getByRole('table', { name: 'NFC playoff probability' })).getByText('Team'))
  const spec = specFor('Playoff probability — Both conferences')
  const [afc, nfc] = ['AFC', 'NFC'].map(name => specFor(`${name} playoff probability`))
  expect(column(spec, 'Conference')).toEqual([...afc.rows.map(() => 'AFC'), ...nfc.rows.map(() => 'NFC')])
  expect(column(spec, 'Team')).toEqual([...column(afc, 'Team'), ...column(nfc, 'Team')])
  await expectExportParity({ surface: 'odds-combined', container: document.body, spec, scope: bothTables(['AFC playoff probability', 'NFC playoff probability']) })
})

it('offers no combined export while one conference is focused', async () => {
  mount('probability', '&conf=NFC')
  await screen.findByRole('table', { name: 'NFC playoff probability' })
  expect(screen.queryByText('Both conferences', { selector: 'span' })).not.toBeInTheDocument()
})

// Screen cells group two numbers; exports keep probability and change in separate columns.
function splitScenarioCells(table) {
  const copy = table.cloneNode(true)
  for (const row of copy.querySelectorAll('tbody tr')) {
    for (const cell of [...row.children].slice(2)) {
      const delta = cell.querySelector('span')
      const extra = document.createElement('td')
      extra.textContent = delta.textContent
      delta.remove()
      cell.after(extra)
    }
  }
  return copy
}

it.each([false, true])('exports What-If score badges, numeric changes and summary with picks=%s', async picked => {
  const data = structuredClone(scenario)
  data.conferences[0].teams[0].dependsOnScores = true
  data.picked = picked ? 1 : 0
  client.simulatePlayoffs.mockResolvedValue(data)
  mount('whatif', picked ? `&picks=${remaining.games[0].gameId}h&v=1` : '')
  await userEvent.click(await screen.findByRole('button', { name: 'Teams', exact: true }))
  const table = await screen.findByRole('table', { name: 'Scenario probabilities' })
  const spec = specFor('What-If probabilities')
  await expectExportParity({ surface: 'whatif-probabilities', container: document.body, spec, scope: splitScenarioCells(table) })
  expect(spec.cols.find(c => c.label === 'Team').weight(spec.rows[0])).toBe('bold')
  const row = spec.rows.find(r => r.dependsOnScores)
  expect(spec.cols.find(c => c.label === 'Team').badges(row)).toEqual([{ kind: 'chip', text: 'Depends on scores' }])
  expect(csvText(spec)).toContain('Depends on scores')
  for (const block of spec.context) expect(aiText(spec)).toContain(block.text)
  expect(buildWorkbook(spec).Sheets.Notes).toBeDefined()
  expect(contextText(spec)).toContain(`${data.picked} of ${data.remaining} games picked`)
  for (const col of spec.cols.filter(c => c.value)) expect(col.z).toBeTruthy()
  for (const week of new Set(remaining.games.map(g => g.week))) {
    const name = [...specs.keys()].find(name => name.startsWith('What-If picks') && specFor(name).rows[0].week === week)
    const picksSpec = specFor(name)
    const details = [...document.querySelectorAll('details')].find(d => d.textContent.includes(picksSpec.rows[0].away.abbrName))
    await expectExportParity({ surface: 'whatif-picks', container: document.body, spec: picksSpec, scope: details, rowless: 'Pick rows are button groups without table semantics; each exported game is matched against the week panel text below.' })
    for (const game of picksSpec.rows) for (const abbr of [game.away.abbrName, game.home.abbrName]) expect(details).toHaveTextContent(abbr)
    expect(picksSpec.rows).toHaveLength(remaining.games.filter(g => g.week === week).length)
    const pick = picksSpec.cols.find(c => c.label === 'Pick')
    for (const game of picksSpec.rows) expect(pick.text(game)).toBe(picked && game.gameId === remaining.games[0].gameId ? 'home' : '')
  }
})

it.each(['', '&small=true', '&goal=division&small=true'])('exports leverage opponent/site, swings, colors and shared other-team text %s', async query => {
  const data = structuredClone(leverage)
  data.games[0].others = []
  const other = { team: data.games[0].home, goal: query.includes('division') ? 'division' : 'playoffs' }
  data.games[1].others = [{ ...other, swing: .15 }]
  data.games[2].others = [{ ...other, swing: -.15 }]
  client.getPlayoffLeverage.mockResolvedValue(data)
  mount('leverage', query)
  await screen.findByRole('table', { name: 'Game swings' })
  const spec = specFor('How much does each game matter')
  await expectExportParity({ surface: 'leverage-swings', container: document.body, spec, scope: screen.getByRole('region', { name: 'Swing table' }) })
  expect(() => expectExportParity({ surface: 'leverage-swings', container: document.body, scope: screen.getByRole('region', { name: 'Swing table' }), spec: { ...spec, cols: spec.cols.map(c => c.label === 'Swing' ? { ...c, value: () => -999 } : c) } })).toThrow(/pp/)
  const gamesSpec = specFor('Biggest games this week')
  await expectExportParity({ surface: 'leverage-games', container: document.body, spec: gamesSpec, scope: screen.getByRole('region', { name: 'Biggest games' }) })
  expect(csvText(gamesSpec)).toContain('No other teams affected')
  const ctx = recordingCanvas()
  const panel = await spec.image.draw(ctx, 900)
  panel.draw(ctx)
  const goal = query.includes('division') ? 'division' : 'playoffs'
  for (const row of spec.rows) {
    expect(ctx.log).toContainEqual(expect.objectContaining({ type: 'text', text: row.team.displayName, font: 'bold 12px sans-serif' }))
    expect(ctx.log).toContainEqual(expect.objectContaining({ type: 'text', text: `${row.side === 'home' ? 'vs' : '@'} ${row.opp.abbrName}` }))
    expect(ctx.log).toContainEqual(expect.objectContaining({ type: 'text', text: `${Math.round(swingPoints(row, goal))} pp` }))
    for (const color of [probShade(row.ifLoss[goal]), probShade(row.ifWin[goal]), swingShade(swingPoints(row, goal))].filter(Boolean)) expect(ctx.log.some(call => call.type === 'rect' && call.color === color)).toBe(true)
  }
  expect(ctx.log.some(call => call.color === 'rgb(234 88 12)')).toBe(spec.rows.length > 0)
  expect(ctx.log.some(call => call.color === 'rgb(37 99 235)')).toBe(spec.rows.length > 0)
  fireEvent.click(within(screen.getByRole('table', { name: 'Biggest games this week' })).getByText('Others affected'))
  const sorted = specFor('Biggest games this week')
  const ids = sorted.rows.map(g => g.gameId)
  expect(ids.indexOf(data.games[1].gameId)).toBeLessThan(ids.indexOf(data.games[2].gameId))
  await expectExportParity({ surface: 'leverage-games', container: document.body, spec: sorted, scope: screen.getByRole('region', { name: 'Biggest games' }) })
})

it('exports the empty swing explanation and shows the no-games state without an export menu', async () => {
  const data = structuredClone(leverage)
  for (const game of data.games) for (const row of game.teams) row.ifWin = { ...row.ifLoss }
  client.getPlayoffLeverage.mockResolvedValue(data)
  const view = mount('leverage')
  await screen.findByText('No swings of 10 points or more. Show small swings to see all teams.')
  const spec = specFor('How much does each game matter')
  await expectExportParity({ surface: 'leverage-swings', container: document.body, spec, scope: screen.getByRole('region', { name: 'Swing table' }) })
  expect(toRows(spec)).toHaveLength(1)
  view.unmount()
  clearLoadCache()
  specs.clear()
  client.getPlayoffLeverage.mockResolvedValue({ ...data, games: [] })
  mount('leverage')
  await screen.findByText('No remaining games this week.')
  expect(specs.size).toBe(0)
})

it('keeps inferred seed marks in Table PNGs while exporting typed seeds and seed sources', async () => {
  client.getPlayoffClinch.mockResolvedValue({ teams: [] })
  const data = structuredClone(picture)
  data.conferences[0].seeds[0].seedSource = 'inferred'
  client.getPlayoffPicture.mockResolvedValue(data)
  mount('picture', '&view=table')
  await screen.findByRole('table', { name: 'AFC playoff picture' })
  const spec = specFor('Playoffs — AFC')
  const row = spec.rows.find(r => r.seed === 1)
  const seed = spec.cols.find(c => c.label === 'Seed')
  expect(seed.value(row)).toBe(1)
  expect(seed.z).toBe('0')
  const ctx = recordingCanvas()
  const table = await layoutTable(spec, ctx)
  table.draw(ctx)
  expect(ctx.log).toContainEqual(expect.objectContaining({ type: 'text', text: '1*' }))
  expect(csvText(spec)).toContain('inferred')
  expect(aiText(spec)).toContain('Seed inferred')
})
