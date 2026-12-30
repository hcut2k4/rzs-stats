import { act, render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'
import LeverageTab from '../components/playoffs/LeverageTab'
import WhatIfTab from '../components/playoffs/WhatIfTab'
import { clearLoadCache } from '../utils/useLoad'
import { probShade, chanceShade, swingShade, swingPoints } from '../utils/playoffOdds'
import * as client from '../api/client'
import * as exports from '../utils/exportTable'
import leverage from './fixtures/playoffs/leverage.json'
import remaining from './fixtures/playoffs/remaining.json'
import scenario from './fixtures/playoffs/simulate.json'
import picture from './fixtures/playoffs/picture.json'
import exact from './fixtures/playoffs/simulate-exact.json'

vi.mock('../api/client')
beforeEach(() => {
  vi.resetAllMocks()
  clearLoadCache()
  client.getPlayoffPicture.mockResolvedValue(structuredClone(picture))
  client.getPlayoffLeverage.mockResolvedValue(structuredClone(leverage))
  client.getPlayoffRemaining.mockResolvedValue(structuredClone(remaining))
  client.simulatePlayoffs.mockResolvedValue(structuredClone(scenario))
})
const bodyRows = table => within(table).getAllByRole('row').slice(1)
const compare = (a, b) => typeof a === 'string' ? b.localeCompare(a) : b - a

it('combines participant probabilities into one table sorted by swing with matching exports and shading', async () => {
  const csv = vi.spyOn(exports, 'exportCsv').mockReturnValue('saved')
  render(<MemoryRouter><LeverageTab season={2} rules="madden" params={new URLSearchParams('small=true')} updateParam={() => {}} /></MemoryRouter>)
  const table = await screen.findByRole('table', { name: 'Game swings' })
  expect(screen.getAllByRole('table')).toHaveLength(2)
  expect(screen.queryByRole('region', { name: 'Win or lose chart' })).not.toBeInTheDocument()
  const participants = leverage.games.flatMap(g => g.teams.map(r => ({ ...r, opp: r.side === 'home' ? g.away : g.home })))
  const sorted = [...participants].sort((a, b) => swingPoints(b, 'playoffs') - swingPoints(a, 'playoffs'))
  expect(bodyRows(table).map(r => r.children[0].textContent)).toEqual(sorted.map(r => r.team.displayName))
  const first = bodyRows(table)[0]
  expect(first.children[2]).toHaveStyle({ background: probShade(sorted[0].ifLoss.playoffs) })
  expect(first.children[5]).toHaveStyle({ background: swingShade(swingPoints(sorted[0], 'playoffs')) })
  expect(within(first).getByRole('link')).toHaveAttribute('href', `/playoffs/${sorted[0].team.abbrName}?season=2`)
  const getters = { Team: r => r.team.displayName, Opp: r => r.opp.abbrName, 'If lose': r => r.ifLoss.playoffs, Range: r => r.current.playoffs, 'If win': r => r.ifWin.playoffs, Swing: r => swingPoints(r, 'playoffs') }
  for (const [label, get] of Object.entries(getters)) {
    const header = within(table).getByRole('columnheader', { name: new RegExp(`^${label}`) })
    await userEvent.click(header)
    expect(header).toHaveAttribute('aria-sort', 'descending')
    const expected = [...participants].sort((a, b) => compare(get(a), get(b)))
    expect(bodyRows(table).map(r => r.children[0].textContent)).toEqual(expected.map(r => r.team.displayName))
    await userEvent.click(within(table.closest('section')).getByTitle('Download every row of the table, in its current sort and columns, as CSV'))
    expect(csv.mock.lastCall[0].rows.map(r => r.team.teamId)).toEqual(expected.map(r => r.team.teamId))
    expect(csv.mock.lastCall[0].image.draw).toBeTypeOf('function')
  }
  const games = screen.getByRole('table', { name: 'Biggest games this week' })
  for (const header of within(games).getAllByRole('columnheader')) {
    await userEvent.click(header)
    expect(header.getAttribute('aria-sort')).not.toBe('none')
  }
  csv.mockRestore()
})

it('shows proven outcomes as exact percentages in the leverage table', async () => {
  const data = structuredClone(leverage)
  const row = data.games[0].teams[0]
  for (const key of ['ifLoss', 'current', 'ifWin']) row[key].playoffs = 1
  client.getPlayoffLeverage.mockResolvedValue(data)
  client.getPlayoffClinch.mockResolvedValue({ teams: [{ team: row.team, playoffs: 'clinched', division: null, oneSeed: null }] })
  render(<MemoryRouter><LeverageTab season={2} rules="madden" params={new URLSearchParams('small=true')} updateParam={() => {}} /></MemoryRouter>)
  const table = await screen.findByRole('table', { name: 'Game swings' })
  const cells = () => bodyRows(table).find(r => r.children[0].textContent === row.team.displayName).children
  await waitFor(() => expect(cells()[2]).toHaveTextContent(/^100%$/))
  expect(cells()[4]).toHaveTextContent(/^100%$/)
})

it('sorts proven scenario results beyond simulated ones that round to the same value', async () => {
  const data = structuredClone(exact)
  const [first, second] = data.conferences[0].teams
  data.conferences = [{ ...data.conferences[0], teams: [first, second] }]
  for (const [r, simulated] of [[first, true], [second, false]]) Object.assign(r, { dependsOnScores: simulated, odds: { playoffs: 1, division: 1, oneSeed: 1 } })
  client.simulatePlayoffs.mockResolvedValue(data)
  render(<MemoryRouter><WhatIfTab season={2} rules="madden" /></MemoryRouter>)
  await userEvent.click(await screen.findByRole('button', { name: 'Teams', exact: true }))
  const table = await screen.findByRole('table', { name: 'Scenario probabilities' })
  await userEvent.click(within(table).getByRole('columnheader', { name: /^Playoffs/ }))
  expect(bodyRows(table)[0]).toHaveTextContent(second.team.displayName)
  expect(bodyRows(table)[0]).toHaveTextContent('100%')
  expect(bodyRows(table)[1]).toHaveTextContent('>99%')
})

it('shows all teams by absolute playoff change in a sticky two-column workspace and sorts every result column', async () => {
  const data = structuredClone(scenario)
  data.conferences[0].teams[0].odds.playoffs = .1
  data.conferences[0].teams[0].baseline.playoffs = .95
  client.simulatePlayoffs.mockResolvedValue(data)
  const csv = vi.spyOn(exports, 'exportCsv').mockReturnValue('saved')
  render(<MemoryRouter><WhatIfTab season={2} rules="madden" /></MemoryRouter>)
  await userEvent.click(await screen.findByRole('button', { name: 'Teams', exact: true }))
  const table = await screen.findByRole('table', { name: 'Scenario probabilities' })
  const teams = data.conferences.flatMap(c => c.teams.map(r => ({ ...r, conference: c.name })))
  expect(bodyRows(table)).toHaveLength(32)
  const expected = [...teams].sort((a, b) => Math.abs(b.odds.playoffs - b.baseline.playoffs) - Math.abs(a.odds.playoffs - a.baseline.playoffs))
  expect(bodyRows(table).map(r => r.children[0].textContent)).toEqual(expected.map(r => r.team.displayName))
  expect(screen.getByLabelText('What-If workspace')).toHaveClass('lg:grid-cols-2')
  expect(screen.getByLabelText('Scenario results')).toHaveClass('lg:sticky', 'lg:top-4', 'lg:overflow-y-auto', 'lg:max-h-[calc(100dvh-2rem)]')
  const row = bodyRows(table).find(r => r.children[0].textContent === data.conferences[0].teams[0].team.displayName)
  expect(row.children[2]).toHaveStyle({ background: probShade(.1) })
  expect(row.children[3]).toHaveStyle({ background: chanceShade(data.conferences[0].teams[0].odds.division) })
  const getters = { Team: r => r.team.displayName, Conf: r => r.conference, Playoffs: r => r.odds.playoffs, Division: r => r.odds.division, 'No. 1 seed': r => r.odds.oneSeed }
  for (const [label, get] of Object.entries(getters)) {
    const header = within(table).getByRole('columnheader', { name: new RegExp(`^${label}`) })
    await userEvent.click(header)
    expect(header).toHaveAttribute('aria-sort', 'descending')
    expect(bodyRows(table).map(r => r.children[0].textContent)).toEqual([...teams].sort((a, b) => compare(get(a), get(b))).map(r => r.team.displayName))
    await userEvent.click(within(screen.getByRole('region', { name: 'What-If teams' })).getByTitle('Download every row of the table, in its current sort and columns, as CSV'))
    await waitFor(() => expect(csv.mock.lastCall[0].rows.map(r => r.team.teamId)).toEqual([...teams].sort((a, b) => compare(get(a), get(b))).map(r => r.team.teamId)))
  }
  csv.mockRestore()
})

it('shows exact seeds in the bracket and jumps to results from the mobile bar', async () => {
  client.simulatePlayoffs.mockResolvedValue(structuredClone(exact))
  render(<MemoryRouter><WhatIfTab season={2} rules="madden" /></MemoryRouter>)
  expect(await screen.findByRole('table', { name: 'Scenario probabilities' })).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Bracket', exact: true }))
  await screen.findByRole('region', { name: 'AFC bracket' })
  expect(screen.queryByRole('button', { name: 'Final seeds' })).not.toBeInTheDocument()
  const results = screen.getByLabelText('Scenario results')
  results.scrollIntoView = vi.fn()
  await userEvent.click(screen.getByRole('button', { name: /^Results ↓/ }))
  expect(results.scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' })
  expect(results).toHaveFocus()
  await userEvent.click(screen.getByRole('button', { name: 'Teams', exact: true }))
  expect(screen.getByRole('table', { name: 'Scenario probabilities' })).toBeInTheDocument()
})

it('keeps the displayed bracket and caption while the next pick is being simulated', async () => {
  const initial = structuredClone(scenario)
  initial.picked = 0
  initial.conferences.forEach((c, i) => { c.scenarioSeeds = structuredClone(picture.conferences[i].seeds) })
  let finish
  client.simulatePlayoffs.mockResolvedValueOnce(initial).mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  render(<MemoryRouter><WhatIfTab season={2} rules="madden" /></MemoryRouter>)
  await userEvent.click(await screen.findByRole('button', { name: 'Bracket', exact: true }))
  const bracket = await screen.findByRole('region', { name: 'AFC bracket' })
  expect(screen.getByText(`0 of ${initial.remaining} games picked · unpicked games are not counted in this bracket`)).toBeInTheDocument()
  const oldOne = initial.conferences[0].scenarioSeeds[0]
  await userEvent.click(screen.getAllByRole('button', { name: `Home ${remaining.games[0].home.abbrName}` })[0])
  await waitFor(() => expect(client.simulatePlayoffs).toHaveBeenCalledTimes(2))
  expect(screen.getByText('Updating...')).toBeInTheDocument()
  expect(within(bracket).getByRole('link', { name: oldOne.team.abbrName })).toBeInTheDocument()
  expect(screen.getByText(`0 of ${initial.remaining} games picked · unpicked games are not counted in this bracket`)).toBeInTheDocument()
  const updated = structuredClone(initial)
  updated.picked = 1
  const seeds = updated.conferences[0].scenarioSeeds
  ;[seeds[0].seed, seeds[1].seed] = [2, 1]
  await act(async () => finish(updated))
  expect(screen.getByText(`1 of ${updated.remaining} games picked · unpicked games are not counted in this bracket`)).toBeInTheDocument()
  expect(screen.getByText('+BYE')).toBeInTheDocument()
  expect(screen.queryByText('Updating...')).not.toBeInTheDocument()
})
