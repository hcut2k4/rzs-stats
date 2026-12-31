import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { vi } from 'vitest'
import GamesPage from '../pages/GamesPage'
import StandingsPage from '../pages/StandingsPage'
import * as client from '../api/client'
import { clearLoadCache } from '../utils/useLoad'
import { delta, seasonTotals } from '../utils/winExpectancy'
import { aiText, buildWorkbook, toRows } from '../utils/exportTable'
import { expectExportParity, rowsScope } from './exportParity'

vi.mock('../api/client')
let spec
vi.mock('../components/ExportMenu', () => ({ default: props => { spec = props.spec; return null } }))

const team = (teamId, abbrName, displayName) => ({ teamId, abbrName, displayName, cityName: 'City', primaryColor: '123456' })
const nyg = team(1, 'NYG', 'Giants')
const was = team(2, 'WAS', 'Commanders')
const dal = team(3, 'DAL', 'Cowboys')
const lac = team(4, 'LAC', 'Chargers')
const game = {
  gameId: 11, nsPk: 900, weekIndex: 0, stageIndex: 1, homeTeam: was, awayTeam: nyg,
  homeScore: 21, awayScore: 6, simulated: true, homeWinProbability: 0.993,
  home: { series: 20, yardsPerSeries: 15.25, firstDownRate: 0.85, turnovers: 0 },
  away: { series: 20, yardsPerSeries: 8.57, firstDownRate: 0.6, turnovers: 2 },
}
const upset = { ...game, gameId: 10, nsPk: 899, homeTeam: lac, awayTeam: dal, simulated: false, awayScore: 24, homeWinProbability: 0.74 }
const tie = { ...game, gameId: 12, nsPk: 901, weekIndex: 1, homeTeam: dal, awayScore: 21, homeWinProbability: 0.25 }
const missing = { ...game, gameId: 13, nsPk: 902, homeTeam: was, awayTeam: lac, weekIndex: 1, homeWinProbability: null, home: null, away: null }
const games = [upset, game, tie, missing]

it('ranks by actual minus expected wins and balances the league across home wins, away wins and ties', () => {
  const { rows } = seasonTotals([upset, game, tie])
  expect(rows.map(r => [r.team.abbrName, r.actual, r.games])).toEqual([
    ['DAL', 1.5, 2], ['WAS', 1, 1], ['NYG', 0.5, 2], ['LAC', 0, 1],
  ])
  expect(rows[0].expected).toBeCloseTo(0.51)
  expect(rows[0].difference).toBeCloseTo(0.99)
  expect(rows.reduce((sum, r) => sum + r.difference, 0)).toBeCloseTo(0)
})

it('leaves incomplete games out of both totals and keeps teams yet to play', () => {
  expect(seasonTotals(games).rows).toEqual(seasonTotals(games.slice(0, 3)).rows)
  expect(seasonTotals(games).missing).toBe(1)
  expect(seasonTotals([game], [dal]).rows[1]).toMatchObject({ team: dal, actual: 0, expected: 0, games: 0 })
})

beforeEach(() => {
  clearLoadCache()
  vi.resetAllMocks()
  client.getSeasons.mockResolvedValue([3])
  client.getAvailableWeeks.mockImplementation((s, stage) => Promise.resolve(stage === 2 ? [18] : [0, 1]))
  client.getStandings.mockResolvedValue([])
  client.getGames.mockResolvedValue([])
  client.getWinExpectancy.mockResolvedValue({ games })
})

const weekly = () => render(<MemoryRouter initialEntries={['/games?tab=deserved']}><GamesPage /></MemoryRouter>)
const season = () => render(<MemoryRouter initialEntries={['/standings?tab=expected']}><StandingsPage /></MemoryRouter>)

it('shows a tie with home on the right and reports missing games only for the selected week', async () => {
  weekly()
  expect(await screen.findByText('21-21 Tie')).toBeInTheDocument()
  expect(screen.getByText(/1 game was left out/)).toBeInTheDocument()
  expect(screen.getByRole('button', { expanded: false })).toHaveAccessibleName(/NYG 75.0%, DAL 25.0%/)
  expect(toRows(spec)[1].slice(4, 9)).toEqual(['Tie', '0.75', '0.25', 'NYG', 'No'])
  client.getWinExpectancy.mockResolvedValue({ games: [{ ...game, weekIndex: 18 }] })
  fireEvent.change(screen.getAllByRole('combobox')[1], { target: { value: '2' } })
  expect(await screen.findByRole('heading', { name: 'Post-Game Win Expectancy, Wild Card' })).toBeInTheDocument()
  expect(spec.api.params).toEqual({ season: 3, stage: 'playoffs' })
  expect(client.getWinExpectancy).toHaveBeenCalledWith(3, 'playoffs')
  fireEvent.click(screen.getByRole('tab', { name: 'Games' }))
  expect(await screen.findByText(/No games found/)).toBeInTheDocument()
})

it('orders winners by replay chance, shows the selected comparison and exports both sides of every game', async () => {
  const { container } = weekly()
  fireEvent.click(await screen.findByRole('button', { name: 'Previous week' }))
  const buttons = await screen.findAllByRole('button', { expanded: false })
  expect(buttons[0]).toHaveAccessibleName('NYG @ WAS 6-21 SIM, NYG 0.7%, WAS 99.3%')
  expect(buttons[1]).toHaveAccessibleName('DAL @ LAC 24-21, LAC 74.0%, DAL 26.0%')
  expect(screen.getByText('PGWE UNDERDOG WON THE GAME')).toBeInTheDocument()
  expect(screen.queryByText(/left out/)).toBeNull()
  fireEvent.click(buttons[0])
  expect(screen.getByText(/^The Commanders earned first downs on 85.0%/)).toHaveTextContent(/about 99.3% of the time\.$/)
  expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('SIM')
  expect(screen.getByRole('link')).toHaveAttribute('href', 'https://neonsportz.com/leagues/RZS/games/900')
  expect(screen.getAllByText('✓')).toHaveLength(3)
  expect(screen.getByText('Turnovers').parentElement).toHaveTextContent('2Turnovers0 ✓')
  expect(toRows(spec)[1]).toEqual(['NYG', 'WAS', '6', '21', 'WAS', '0.007', '0.993', 'WAS', 'No', 'SIM', '0.6', '8.57', '2', '20', '0.85', '15.25', '0', '20', 'https://neonsportz.com/leagues/RZS/games/900'])
  expect(toRows(spec)[2].slice(4, 10)).toEqual(['DAL', '0.26', '0.74', 'LAC', 'Yes', 'No'])
  expect(aiText(spec)).toContain('/api/win-expectancy?season=3&stage=regular')
  expect(aiText(spec)).toContain('/api/efficiency and /api/win-expectancy take a NAME')
  const workbook = buildWorkbook(spec)
  expect(workbook.Sheets[workbook.SheetNames[0]].F2).toMatchObject({ t: 'n', v: 0.007, z: '0.0%' })
  const scope = rowsScope(buttons, text => text.split(/ @ |-/))
  const stats = screen.getByRole('group', { name: 'Game stats' })
  const values = rowsScope([stats], text => /^\d/.test(text) ? [text] : [])
  scope.querySelector('tr').append(...values.querySelectorAll('td'))
  scope.append(...[...container.querySelectorAll('section p')].map(p => p.cloneNode(true)))
  await expectExportParity({ surface: 'weekly-deserved', container, spec, scope })
  fireEvent.click(buttons[1])
  expect(screen.getByRole('link')).toHaveAttribute('href', 'https://neonsportz.com/leagues/RZS/games/899')
})

it('shows and exports ranked regular-season totals through the latest usable week', async () => {
  const { container } = season()
  const list = await screen.findByRole('list')
  expect(screen.getByText(/Season 106 · Weeks 1–2/)).toBeInTheDocument()
  expect(screen.getByText(/3 regular-season games counted/)).toBeInTheDocument()
  expect(screen.getByText(/1 game was left out/)).toBeInTheDocument()
  const items = within(list).getAllByRole('listitem')
  expect(items[0]).toHaveTextContent('DAL+0.99(1.5 vs. 0.51)')
  expect(items[3]).toHaveTextContent('LAC-0.74')
  expect(toRows(spec)[1]).toEqual(['1', 'DAL', '2', '1.5', '0.51', '0.99'])
  expect(spec.api.params).toEqual({ season: 3, stage: 'regular' })
  const scope = rowsScope(items, text => text.replace(/[()]/g, '').split(' vs. '))
  scope.append(...[...container.querySelectorAll('section p')].map(p => p.cloneNode(true)))
  await expectExportParity({ surface: 'season-expected-wins', container, spec, scope })
})

it('keeps the chosen season and its export when the previous season arrives late', async () => {
  let resolve
  client.getSeasons.mockResolvedValue([2, 3])
  client.getWinExpectancy.mockReturnValueOnce(new Promise(done => { resolve = done }))
    .mockResolvedValueOnce({ games: [game] })
  season()
  await waitFor(() => expect(client.getWinExpectancy).toHaveBeenCalledWith(3, 'regular'))
  fireEvent.change(screen.getByRole('combobox', { name: 'Season' }), { target: { value: '2' } })
  await screen.findByText(/Season 105 · Week 1/)
  await act(() => resolve({ games }))
  expect(screen.getAllByRole('listitem')).toHaveLength(2)
  expect(spec.api.params).toEqual({ season: 2, stage: 'regular' })
  expect(toRows(spec)[1][1]).toBe('WAS')
})

it.each([['week', weekly], ['season', season]])('explains an empty %s when no games have usable stats', async (_, show) => {
  client.getWinExpectancy.mockResolvedValue({ games: [missing] })
  show()
  expect(await screen.findByText(/games with usable stats/)).toHaveTextContent('1 game was left out')
})

it('says in plain words what the favorite did better and what the underdog did better', async () => {
  const mixed = {
    ...game, gameId: 14, nsPk: 903, weekIndex: 1, homeTeam: lac, awayTeam: dal, awayScore: 16, homeScore: 17, simulated: false, homeWinProbability: 0.129,
    home: { series: 14, yardsPerSeries: 13.21, firstDownRate: 0.714, turnovers: 0 },
    away: { series: 27, yardsPerSeries: 12.37, firstDownRate: 0.889, turnovers: 0 },
  }
  client.getWinExpectancy.mockResolvedValue({ games: [mixed] })
  weekly()
  fireEvent.click(await screen.findByRole('button', { name: /DAL @ LAC/ }))
  expect(screen.getByText(/^The Cowboys earned/)).toHaveTextContent(
    'The Cowboys earned first downs on 88.9% of their sets of downs to 71.4%, though the Chargers gained 13.21 yards per set of downs to 12.37, so a replay would go to the Cowboys about 87.1% of the time.')
})

it('never prints a signed zero for a difference that rounds to nothing', () => {
  expect([delta(-0.002), delta(0.004), delta(1.234), delta(-1.234)]).toEqual(['0.00', '0.00', '+1.23', '-1.23'])
})
