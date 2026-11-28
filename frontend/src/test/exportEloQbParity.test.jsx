import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { vi } from 'vitest'
import EloPage from '../pages/EloPage'
import QbPage from '../pages/QbPage'
import * as client from '../api/client'
import { clearLoadCache } from '../utils/useLoad'
import { expectExportParity, recordingCanvas } from './exportParity'
import { layoutTable, IMAGE } from '../utils/tableImage'
import { toRows } from '../utils/exportTable'

vi.mock('../api/client')
const { specs } = vi.hoisted(() => ({ specs: new Map() }))
vi.mock('../components/ExportMenu', () => ({ default: ({ spec }) => { specs.set(spec.name, spec); return null } }))

const teams = [
  { teamId: 1, abbrName: 'BUF', displayName: 'Bills', rank: 1, elo: 1620.45, change: 12.54, rankChange: 3, gamesCounted: 35 },
  { teamId: 2, abbrName: 'MIA', displayName: 'Dolphins', rank: 2, elo: 1479.55, change: -12.54, rankChange: -2, gamesCounted: 34 },
  { teamId: 3, abbrName: 'NYJ', displayName: 'Jets', rank: 3, elo: 1500, change: 0, rankChange: null, gamesCounted: 0 },
  { teamId: 4, abbrName: 'NE', displayName: 'Patriots', rank: 4, elo: 1500, change: 0, rankChange: 0, gamesCounted: 0 },
]
const qb = { rosterId: '1', playerName: 'Max White', teamAbbr: 'BUF', rank: 1, rankChange: 3, qualified: true, gamesPlayed: 4, passAtt: 31, passComp: 22, passYds: 285, passTd: 4, passInt: 2, tdPct: 4 / 31, intPct: 2 / 31, tdToInt: 2, passSacks: 3, sackYardsLost: 18.54, fumblesLost: 0.6667, tanya: 8.4123, anya: 7.9123, rushValue: -2.2512, passerRating: 123.456, rushAtt: 3, rushYds: 17, rushYdsPerAtt: 17 / 3, rushTd: 1 }
const qbs = [qb, { ...qb, rosterId: '2', playerName: 'Caleb Williams', rank: 2, rankChange: -2, teamAbbr: 'MIA' }, { ...qb, rosterId: '3', playerName: 'New Starter', rank: 3, rankChange: null }, { ...qb, rosterId: '4', playerName: 'Backup Player', rank: null, rankChange: 0, qualified: false }]
const game = { gameId: 1, season: 2, week: 2, awayTeam: teams[0], homeTeam: teams[1], awayPregameElo: 1500, homePregameElo: 1600, awayPostgameElo: 1512.54, homePostgameElo: 1587.46, awayScore: 24, homeScore: 10, awayWinProbability: 0.3, homeWinProbability: 0.7, margin: 14, movMultiplier: 1.234 }
const upcoming = [0.25, 0.52, 0.49].map((prob, i) => ({ gameId: i + 2, season: 2, week: i === 0 ? 2 : 3, awayTeam: teams[0], homeTeam: teams[1], awayElo: 1620.45, homeElo: 1479.55, homeWinProbability: prob, awayWinProbability: 1 - prob }))

beforeEach(() => {
  specs.clear()
  clearLoadCache()
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  client.getPublicEloConfig.mockResolvedValue(null)
  client.getEloHistory.mockResolvedValue([{ teamId: 1, season: 2, week: 2, endElo: 1620.45 }])
  client.getEloRatings.mockResolvedValue(teams)
  client.getEloGames.mockResolvedValue([game, { ...game, gameId: 2, awayScore: 10, homeScore: 24 }])
  client.getEloUpcoming.mockResolvedValue(upcoming)
  client.getSeasons.mockResolvedValue([2])
  client.getAvailableWeeks.mockResolvedValue([2])
  client.getQbLeaderboard.mockImplementation(params => Promise.resolve(qbs.filter(row => params.includeUnqualified || row.qualified !== false)))
  client.getQbMovement.mockResolvedValue({ risers: [qbs[0]], fallers: [qbs[1]], series: [] })
})
afterEach(() => { vi.resetAllMocks(); vi.unstubAllGlobals() })

// Composite screen cells and lists become semantic cells without losing their row membership.
function semanticScope(source, listRows = []) {
  const root = source.cloneNode(true)
  root.querySelectorAll('[hidden],[aria-hidden="true"],img').forEach(node => node.remove())
  const parts = node => {
    if (node.nodeType === 3) return node.textContent.trim() ? [node.textContent.trim()] : []
    if (!node.children.length) return node.textContent.trim() ? [node.textContent.trim()] : []
    return [...node.childNodes].flatMap(parts)
  }
  for (const row of root.querySelectorAll('tbody tr')) {
    const cells = [...row.cells].flatMap(parts)
    row.replaceChildren(...cells.flatMap(text => /^\d+–\d+$/.test(text) ? text.split('–') : [text]).map(text => {
      const td = document.createElement('td')
      td.textContent = text
      return td
    }))
  }
  if (listRows.length) {
    const table = document.createElement('table')
    for (const sourceRow of listRows) {
      const tr = document.createElement('tr')
      for (const text of parts(sourceRow.cloneNode(true))) {
        const td = document.createElement('td')
        td.textContent = text.replace(/^#(?=\d)/, '')
        tr.append(td)
      }
      table.append(tr)
    }
    root.querySelectorAll('ul').forEach(node => node.remove())
    root.querySelectorAll('.divide-y').forEach(node => node.remove())
    root.append(table)
  }
  return root
}
async function show(page = 'elo', tab = 'ratings') {
  const view = render(<MemoryRouter initialEntries={[`/elo?tab=${tab}`]}>{page === 'elo' ? <EloPage /> : <QbPage />}</MemoryRouter>)
  await waitFor(() => expect(specs.has(page === 'qb' ? 'QB Leaderboard' : tab === 'games' ? 'Elo Played Games' : 'Elo Ratings')).toBe(true))
  return view.container
}
async function parity(container, name, source, listRows, { surface }) {
  const spec = specs.get(name)
  await expectExportParity({ surface, container, spec, scope: semanticScope(source, listRows) })
  if (source.querySelector('td[style*="background-color"]')) expect(spec.cols.some(col => col.color)).toBe(true)
  for (const col of spec.cols.filter(col => col.value)) expect(col.z, `${name}: ${col.label}`).toBeTruthy()
  return spec
}
async function draw(spec) {
  const ctx = recordingCanvas()
  const table = await layoutTable(spec, ctx)
  table.draw(ctx)
  return ctx.log.filter(call => call.type === 'text')
}

it('preserves Elo movement arrows, values, rating method and mover lists after sorting', async () => {
  const container = await show()
  const table = container.querySelector('table')
  const section = table.parentElement.parentElement.cloneNode(true)
  section.querySelector('.grid').remove()
  const spec = await parity(container, 'Elo Ratings', section, undefined, { surface: 'elo-ratings' })
  expect(toRows(spec).slice(1).map(row => row.at(-1))).toEqual(['▲ 3', '▼ 2', '–', '–'])
  const log = await draw(spec)
  expect(log).toEqual(expect.arrayContaining([expect.objectContaining({ text: '▲ 3', color: IMAGE.good }), expect.objectContaining({ text: '▼ 2', color: IMAGE.bad })]))
  expect(spec.cols.find(c => c.label === 'Change').tone(teams[1])).toBe('bad')
  const movers = container.querySelector('.grid')
  await parity(container, 'Elo Movers', movers, [...movers.querySelectorAll('li')], { surface: 'elo-movers' })
  fireEvent.click(screen.getByRole('columnheader', { name: 'Change' }))
  await parity(container, 'Elo Ratings', table.parentElement, undefined, { surface: 'elo-ratings' })
})

it('preserves upset results, separately colored Elo changes and the upset explanation', async () => {
  const container = await show('elo', 'games')
  const spec = await parity(container, 'Elo Played Games', container.querySelector('table').parentElement, undefined, { surface: 'elo-played' })
  const log = await draw(spec)
  expect(log).toEqual(expect.arrayContaining([expect.objectContaining({ text: '+12.5', color: IMAGE.good }), expect.objectContaining({ text: '-12.5', color: IMAGE.bad })]))
  expect(spec.context[0].text).toBe(container.querySelector('table').parentElement.querySelector('p').textContent)
})

it('preserves projected scope, toss-up counts, underdog tones, outlook key and frozen ratings caveat', async () => {
  const container = await show('elo', 'games')
  const section = container.querySelectorAll('table')[1].parentElement.parentElement
  let spec = await parity(container, 'Elo Projected', section, undefined, { surface: 'elo-projected' })
  const away = spec.cols.find(c => c.label === 'Away')
  const home = spec.cols.find(c => c.label === 'Home')
  expect(away.weight(spec.rows[0])).toBe('bold')
  expect(home.tone(spec.rows[0])).toBe('muted')
  fireEvent.click(screen.getByRole('button', { name: 'Rest of season' }))
  spec = await parity(container, 'Elo Projected', section, undefined, { surface: 'elo-projected' })
  expect(spec.context[0].text).toContain('2 toss-ups remaining this season.')
  expect(home.tone(spec.rows[0])).toBe('ink')
  expect(home.weight(spec.rows[0])).toBe('bold')
  fireEvent.click(screen.getByRole('columnheader', { name: 'Week' }))
  await parity(container, 'Elo Projected', section, undefined, { surface: 'elo-projected' })
})

it('preserves QB arrows, new status, unqualified rows and precise rates across presets and scopes', async () => {
  const container = await show('qb')
  const scope = () => container.querySelector('table').parentElement.parentElement
  await parity(container, 'QB Leaderboard', scope(), undefined, { surface: 'qb-leaderboard' })
  fireEvent.click(screen.getByLabelText(/Show unqualified/))
  await waitFor(() => expect(specs.get('QB Leaderboard').api.params.includeUnqualified).toBe(true))
  for (const preset of ['Efficiency', 'Classic', 'Rushing', 'All']) {
    fireEvent.click(screen.getByRole('button', { name: preset, exact: true }))
    await parity(container, 'QB Leaderboard', scope(), undefined, { surface: 'qb-leaderboard' })
  }
  const spec = specs.get('QB Leaderboard')
  expect(toRows(spec).slice(1).map(row => row.at(-2))).toEqual(expect.arrayContaining(['▲3', '▼2', 'new', '']))
  expect(toRows(spec).slice(1).find(row => row.includes('Backup Player')).at(-1)).toBe('Unqualified')
  expect(spec.rowMuted(qbs[3])).toBe(true)
  const log = await draw(spec)
  expect(log).toEqual(expect.arrayContaining([expect.objectContaining({ text: '▲3', color: IMAGE.good }), expect.objectContaining({ text: '▼2', color: IMAGE.bad }), expect.objectContaining({ text: 'new', color: IMAGE.muted }), expect.objectContaining({ text: 'Backup Player', color: IMAGE.muted })]))
  for (const scopeName of ['Week', 'All-time']) {
    fireEvent.click(screen.getByRole('button', { name: scopeName, exact: true }))
    await waitFor(() => expect(specs.get('QB Leaderboard').api.params.scope).toBe(scopeName === 'Week' ? 'week' : 'alltime'))
    await parity(container, 'QB Leaderboard', scope(), undefined, { surface: 'qb-leaderboard' })
  }
})

it('preserves QB movement arrow badges, ranks and values for each comparison basis', async () => {
  const container = await show('qb')
  fireEvent.click(screen.getByRole('tab', { name: 'Movement' }))
  await waitFor(() => expect(specs.has('QB Movement')).toBe(true))
  const section = () => container.querySelector('.grid')
  let spec = await parity(container, 'QB Movement', section(), [...section().querySelectorAll('.divide-y > div')], { surface: 'qb-movement' })
  const log = await draw(spec)
  expect(log).toEqual(expect.arrayContaining([expect.objectContaining({ text: '▲3', color: IMAGE.good }), expect.objectContaining({ text: '▼2', color: IMAGE.bad })]))
  client.getQbMovement.mockResolvedValue({ risers: [qb], fallers: [], series: [] })
  fireEvent.click(screen.getByRole('button', { name: 'All-time', exact: true }))
  await waitFor(() => expect(specs.get('QB Movement').api.params.basis).toBe('alltime'))
  spec = await parity(container, 'QB Movement', section(), [...section().querySelectorAll('.divide-y > div')], { surface: 'qb-movement' })
  expect(spec.context[0].text).toContain('No fallers over this window')
})


it('offers no Elo table export when ratings and games are empty', async () => {
  client.getEloRatings.mockResolvedValue([])
  client.getEloGames.mockResolvedValue([])
  client.getEloUpcoming.mockResolvedValue([])
  const { container } = render(<MemoryRouter><EloPage /></MemoryRouter>)
  await screen.findByText('No ratings available.')
  expect(specs.size).toBe(0)
  fireEvent.click(screen.getByRole('tab', { name: 'Games' }))
  await screen.findByText('No games for this week.')
  expect(container.querySelector('table')).toBeNull()
  expect(specs.size).toBe(0)
})

it('offers no QB table export when nobody qualifies or moves', async () => {
  client.getQbLeaderboard.mockResolvedValue([])
  client.getQbMovement.mockResolvedValue({ risers: [], fallers: [], series: [] })
  render(<MemoryRouter><QbPage /></MemoryRouter>)
  await screen.findByText('No quarterbacks met the attempt minimum.')
  expect(specs.size).toBe(0)
  fireEvent.click(screen.getByRole('tab', { name: 'Movement' }))
  await screen.findByText(/No risers over this window/)
  await screen.findByText(/No fallers over this window/)
  expect(specs.size).toBe(0)
})
