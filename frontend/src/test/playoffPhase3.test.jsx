import { act, render, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import PlayoffsPage from '../pages/PlayoffsPage'
import PlayoffOutlook from '../components/team/PlayoffOutlook'
import WhatIfTab from '../components/playoffs/WhatIfTab'
import ClinchBadge, { markerOdds, useClinch } from '../components/playoffs/ClinchBadge'
import PlayoffPathPage from '../pages/PlayoffPathPage'
import { parsePicks, encodePicks, pathScenario } from '../utils/playoffScenario'
import { clearLoadCache } from '../utils/useLoad'
import * as client from '../api/client'
import * as exports from '../utils/exportTable'

import remainingFixture from './fixtures/playoffs/remaining.json'
import simulateFixture from './fixtures/playoffs/simulate.json'
import exactFixture from './fixtures/playoffs/simulate-exact.json'
import pathFixture from './fixtures/playoffs/path.json'
import scenariosFixture from './fixtures/playoffs/path-scenarios.json'
import clinchFixture from './fixtures/playoffs/clinch.json'
import oddsFixture from './fixtures/playoffs/odds.json'
import pictureFixture from './fixtures/playoffs/picture.json'

vi.mock('../api/client')

const games = remainingFixture.games.filter(g => [252, 258, 271].includes(g.gameId)).map(g => g.gameId === 258 ? { ...g, homeWinProb: .3 } : g)
const A = games[0].home
const B = games[0].away
const odds = { ...simulateFixture.conferences[0].teams[0].odds, playoffs: 1, division: 0.6, oneSeed: 0.2 }
const result = (extra = {}) => ({ ...structuredClone(simulateFixture), ...extra })
const path = () => ({ ...structuredClone(pathFixture), team: A,
  markers: { ...pathFixture.markers, playoffs: 'clinched' },
  winOut: { ...pathFixture.winOut, playoffs: .999 },
  winOutRisks: [{ ...games[2], rootFor: 'home', swing: -0.09 }],
})
function Where() { return <output data-testid="url">{useLocation().search}</output> }
const show = (search = '', season = 2) => render(<MemoryRouter initialEntries={[`/playoffs?tab=whatif${search}`]}><WhatIfTab season={season} rules="nfl" /><Where /></MemoryRouter>)
const formats = region => ['XLSX', 'CSV', 'PNG', 'AI'].forEach(name => expect(within(region).getByRole('button', { name })).toBeInTheDocument())
beforeEach(() => {
  vi.resetAllMocks()
  clearLoadCache()
  client.getPlayoffRemaining.mockResolvedValue({ ...remainingFixture, games })
  client.simulatePlayoffs.mockResolvedValue(result())
  client.getPlayoffPath.mockResolvedValue(path())
})
afterEach(() => vi.useRealTimers())

it('round trips compact picks and ignores malformed, unsafe and unknown ids', () => {
  const picks = parsePicks('252h,garbage,258x,99a,252t,258a,-271h,9007199254740993h', games)
  expect(picks).toEqual([{ gameId: 252, result: 'tie' }, { gameId: 258, result: 'away' }])
  expect(encodePicks(picks)).toBe('252t,258a')
  expect(parsePicks(encodePicks(picks), games)).toEqual(picks)
})
it('restores URL picks, opens next week and supports controls, favorites, wins out and clear', async () => {
  show('&picks=252t,999h,bad')
  expect(await screen.findByRole('button', { name: 'Tie', pressed: true })).toBeInTheDocument()
  expect(screen.getByText('Week 17').closest('details')).toHaveAttribute('open')
  expect(screen.getByText('Week 18').closest('details')).not.toHaveAttribute('open')
  await userEvent.click(screen.getAllByRole('button', { name: 'Home BUF' })[0])
  expect(screen.getByTestId('url')).toHaveTextContent('picks=252h')
  await userEvent.click(screen.getAllByRole('button', { name: 'Home BUF' })[0])
  expect(screen.getByTestId('url')).not.toHaveTextContent('picks=')
  await userEvent.click(screen.getByRole('button', { name: 'Pick favorites' }))
  expect(screen.getByTestId('url')).toHaveTextContent('picks=252h%2C258a%2C271a')
  await userEvent.selectOptions(screen.getByLabelText('Wins out team'), '1')
  await userEvent.click(screen.getByRole('button', { name: 'BUF wins out' }))
  expect(screen.getByTestId('url')).toHaveTextContent('picks=252h%2C258h%2C271a')
  await userEvent.click(screen.getByRole('button', { name: 'Clear all' }))
  await userEvent.click(screen.getAllByRole('button', { name: 'Pick favorites this week' })[0])
  expect(screen.getByTestId('url')).toHaveTextContent('picks=252h')
})
it('debounces simulation with only known picks and the current rules', async () => {
  vi.useFakeTimers()
  const data = result()
  data.conferences[0].teams[0].odds = { ...data.conferences[0].teams[0].odds, playoffs: 1, division: .6, oneSeed: .04 }
  data.conferences[0].teams[0].baseline = { ...data.conferences[0].teams[0].baseline, playoffs: .8, division: .595, oneSeed: .14 }
  client.simulatePlayoffs.mockResolvedValue(data)
  show('&picks=252h,99a,nope')
  await act(async () => {})
  await act(async () => vi.advanceTimersByTime(399))
  expect(client.simulatePlayoffs).not.toHaveBeenCalled()
  await act(async () => vi.advanceTimersByTime(1))
  expect(client.simulatePlayoffs).toHaveBeenCalledWith({ season: 2, rules: 'madden', picks: [{ gameId: 252, result: 'home' }] }, expect.any(AbortSignal))
  fireEvent.click(screen.getByRole('button', { name: 'Teams', exact: true }))
  const region = screen.getByRole('region', { name: 'What-If teams' })
  expect(region).toHaveTextContent('↑ 20 pp')
  expect(region).toHaveTextContent('↓ 10 pp')
  expect(region).not.toHaveTextContent('↑ 1 pp')
  formats(region)
})
it('shows exact seeds, tiebreak reasons and score dependence in the bracket', async () => {
  const data = structuredClone(exactFixture)
  const row = { ...data.conferences[0].seeds[0], reasons: ['Point differential decides the order.'], dependsOnScores: true }
  data.conferences[0].scenarioSeeds = [row, ...data.conferences[0].seeds.slice(1)]
  client.simulatePlayoffs.mockResolvedValue(data)
  show('&picks=252h,258h,271h')
  await userEvent.click(await screen.findByRole('button', { name: 'Bracket', exact: true }))
  const bracket = await screen.findByRole('region', { name: 'AFC bracket' })
  expect(bracket).toHaveTextContent('Depends on scores')
  expect(within(bracket).getByLabelText(`Tiebreak for ${row.team.abbrName}`)).toHaveAccessibleDescription('Point differential decides the order.')
  expect(screen.getByText(/32 of 32 games picked/)).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Teams', exact: true }))
  expect(screen.getByRole('table', { name: 'Scenario probabilities' })).toBeInTheDocument()
})
it('cancels an old simulation and ignores its late response', async () => {
  let finish
  client.simulatePlayoffs.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  show()
  await waitFor(() => expect(client.simulatePlayoffs).toHaveBeenCalledTimes(1))
  const signal = client.simulatePlayoffs.mock.calls[0][1]
  await userEvent.click(screen.getAllByRole('button', { name: 'Home BUF' })[0])
  expect(signal.aborted).toBe(true)
  await userEvent.click(await screen.findByRole('button', { name: 'Teams', exact: true }))
  await screen.findByRole('table', { name: 'Scenario probabilities' })
  await act(async () => finish(result({ simulations: 123 })))
  expect(screen.queryByText(/123 seasons/)).not.toBeInTheDocument()
})
it('copies a scenario URL with normalized picks', async () => {
  const user = userEvent.setup()
  const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
  show('&picks=252h,99a')
  await user.click(await screen.findByRole('button', { name: 'Copy link' }))
  const params = new URL(write.mock.calls[0][0]).searchParams
  expect(params.get('picks')).toBe('252h')
  expect(params.get('season')).toBe('2')
  expect(params.get('v')).toBe('1')
  expect(screen.getByText('1 picks were removed because those games are already played')).toBeInTheDocument()
  expect(screen.getByText('Link copied')).toBeInTheDocument()
})
it.each(['remaining', 'simulation'])('shows a recoverable error for %s failure', async failure => {
  if (failure === 'remaining') client.getPlayoffRemaining.mockRejectedValue(new Error())
  else client.simulatePlayoffs.mockRejectedValue(new Error())
  show()
  expect(await screen.findByText(failure === 'remaining' ? /Could not load remaining/ : /Could not simulate/)).toBeInTheDocument()
})
it('prioritizes badges, explains proof and formats proven extremes', () => {
  const { rerender } = render(<ClinchBadge markers={{ playoffs: 'clinched', division: 'clinched', oneSeed: 'clinched' }} />)
  const badge = screen.getByText('Clinched No. 1 seed')
  expect(badge.closest('[aria-describedby]')).toHaveAccessibleDescription("Guaranteed under Madden 27's tiebreak rules for every possible result of the remaining games, including ties. No badge means it isn't settled yet.")
  expect(screen.queryByText('Clinched division')).not.toBeInTheDocument()
  rerender(<ClinchBadge markers={{ playoffs: 'eliminated', division: 'eliminated', oneSeed: 'eliminated' }} />)
  expect(screen.getByText('Eliminated from the playoffs')).toBeInTheDocument()
  expect(screen.queryByText('Eliminated from the division')).not.toBeInTheDocument()
  expect(markerOdds(0.999, null)).toBe('>99%')
  expect(markerOdds(0.999, 'clinched')).toBe('100%')
  expect(markerOdds(0.001, 'eliminated')).toBe('0%')
  expect(markerOdds(0.001, null)).toBe('<1%')
})
it.each([null, 'failure'])('silently omits markers on %s clinch data', async mode => {
  if (mode) client.getPlayoffClinch.mockRejectedValue(new Error())
  else client.getPlayoffClinch.mockResolvedValue(null)
  function Markers() { const data = useClinch(2, 'nfl'); return <ClinchBadge markers={data?.teams?.[0]} /> }
  const { container } = render(<Markers />)
  await act(async () => {})
  expect(container).toBeEmptyDOMElement()
})
const showPath = () => render(<MemoryRouter initialEntries={['/playoffs/buf?season=2&rules=nfl']}><Routes><Route path="/playoffs/:abbr" element={<PlayoffPathPage />} /></Routes></MemoryRouter>)
it('renders path sections in order, proof wording, tables, exports and scenario link', async () => {
  const data = path(); data.markers.oneSeed = null
  client.getPlayoffPath.mockResolvedValue(data)
  showPath()
  await screen.findByRole('heading', { name: `The ${A.displayName} are in` })
  expect(client.getPlayoffPath).toHaveBeenCalledWith('BUF', 2, 'madden')
  expect(screen.getByText(/They have clinched a playoff spot/)).toBeInTheDocument()
  const tables = ['Chances by final record', `What if the ${A.displayName} win out?`, `Who else to root for if the ${A.displayName} win out`, `Where could the ${A.displayName} finish?`]
  expect(screen.getAllByRole('heading', { level: 2 }).map(h => h.textContent)).toEqual([`The ${A.displayName} are in`, ...tables])
  expect(screen.getByText('Clinched playoffs')).toBeInTheDocument()
  for (const title of tables) formats(screen.getByRole('region', { name: title }))
  const link = await screen.findByRole('link', { name: `Try it in What-If: the ${A.displayName} win out and the games above go their way` })
  const url = new URL(link.getAttribute('href'), 'https://example.com')
  expect(url.searchParams.get('picks')).toBe('252h,258h,271h')
})
it('only claims control of destiny when proven', async () => {
  const data = path(); data.winOut.controlsDestiny = true; data.markers = { playoffs: null, division: null, oneSeed: null }
  client.getPlayoffPath.mockResolvedValue(data)
  showPath()
  expect(await screen.findByText(/^They control their own destiny\./)).toHaveTextContent('If they win all 2 games they have left, they are in, no matter what anyone else does.')
  const row = within(screen.getByRole('table', { name: `What if the ${A.displayName} win out?` })).getAllByRole('row')[1]
  expect(row.cells[0]).toHaveTextContent('Make the playoffs')
  expect(row.cells[2]).toHaveTextContent(/^100%$/)
})
it('does not claim a spot for a live team whose win out is unproven', async () => {
  const data = path(); data.markers.playoffs = null
  client.getPlayoffPath.mockResolvedValue(data)
  showPath()
  expect(await screen.findByText(/^They would almost certainly be in\./)).toHaveTextContent('more than 99% of the time, but it is not mathematically guaranteed yet.')
  expect(screen.queryByText(/control their own destiny/)).not.toBeInTheDocument()
  expect(screen.getByRole('table', { name: `How many wins do the ${A.displayName} need?` })).toBeInTheDocument()
})
it('shows path loading and a useful 404 state', async () => {
  let fail
  client.getPlayoffPath.mockReturnValue(new Promise((resolve, reject) => { fail = reject }))
  showPath()
  expect(screen.getByText('Loading path to the playoffs…')).toBeInTheDocument()
  await act(async () => fail({ response: { status: 404 } }))
  expect(screen.getByText(/No playoff path available/)).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Back to Playoffs' })).toBeInTheDocument()
})
it('builds win-out links with team wins taking precedence over helpful picks', () => {
  const data = path(); data.rootThisWeek = [{ ...games[0], rootFor: 'away' }]
  expect(new URL(pathScenario(data, games), 'https://example.com').searchParams.get('picks')).toBe('252h,258h,271h')
})

it('shows clinch markers and proven odds on Picture, Odds and the outlook card', async () => {
  client.getSeasons.mockResolvedValue([2])
  client.getPlayoffClinch.mockResolvedValue({ ...clinchFixture, teams: clinchFixture.teams.map(row => row.team.teamId === A.teamId ? { ...row, playoffs: 'clinched', division: 'clinched' } : row) })
  client.getPlayoffOdds.mockResolvedValue(oddsFixture)
  client.getPlayoffPicture.mockResolvedValue(pictureFixture)
  const view = render(<MemoryRouter initialEntries={['/playoffs?view=table']}><PlayoffsPage /></MemoryRouter>)
  const picture = await screen.findByRole('table', { name: 'AFC playoff picture' })
  expect(picture).toHaveTextContent('Clinched division')
  expect(picture).toHaveTextContent('100%')
  await userEvent.click(screen.getByRole('tab', { name: 'Probability' }))
  const table = await screen.findByRole('table', { name: 'AFC playoff probability' })
  expect(table).toHaveTextContent('Clinched division')
  expect(table).toHaveTextContent('100%')
  view.unmount()
  render(<MemoryRouter><PlayoffOutlook teamId={1} season={2} /></MemoryRouter>)
  const outlook = await screen.findByRole('region', { name: 'Playoff outlook' })
  expect(outlook).toHaveTextContent('Clinched division')
  await userEvent.click(within(outlook).getByText('Show data'))
  expect(within(outlook).getByRole('table', { name: 'Playoff outlook' })).toHaveTextContent('100%')
  expect(within(outlook).getByRole('link', { name: 'Path to the playoffs →' })).toBeInTheDocument()
})
it('keeps Picture usable without an error banner when clinch fails', async () => {
  client.getSeasons.mockResolvedValue([2])
  client.getPlayoffClinch.mockRejectedValue(new Error('unavailable'))
  client.getPlayoffPicture.mockResolvedValue(pictureFixture)
  render(<MemoryRouter initialEntries={['/playoffs?view=table']}><PlayoffsPage /></MemoryRouter>)
  const table = await screen.findByRole('table', { name: 'AFC playoff picture' })
  expect(table).toHaveTextContent('80%')
  expect(table).not.toHaveTextContent('Clinched')
  expect(screen.queryByText(/Could not load/)).not.toBeInTheDocument()
})
it('retries a failed simulation without changing the scenario', async () => {
  client.simulatePlayoffs.mockRejectedValueOnce(new Error())
  show('&picks=252h')
  await userEvent.click(await screen.findByRole('button', { name: 'Retry simulation' }))
  await userEvent.click(await screen.findByRole('button', { name: 'Teams', exact: true }))
  await screen.findByRole('table', { name: 'Scenario probabilities' })
  expect(client.simulatePlayoffs).toHaveBeenCalledTimes(2)
  expect(client.simulatePlayoffs.mock.calls[1][0].picks).toEqual([{ gameId: 252, result: 'home' }])
})

it('uses the baseline simulation count for empty picks and displays the returned count', async () => {
  client.simulatePlayoffs.mockResolvedValue(result({ simulations: 20000 }))
  show()
  expect(await screen.findByText(/20,000 seasons/)).toBeInTheDocument()
  expect(client.simulatePlayoffs.mock.calls[0][0]).toEqual({ season: 2, rules: 'madden', picks: [] })
})

it.each([undefined, false, true])('keeps fractional exact odds unproven for teams outside final seeds (flag %s)', async flag => {
  const data = result({ exact: true })
  data.conferences[0].seeds = []
  data.conferences[0].teams = [{ ...data.conferences[0].teams[0], team: B, dependsOnScores: flag, odds: { playoffs: .001, division: .999, oneSeed: 0 }, baseline: odds }]
  client.simulatePlayoffs.mockResolvedValue(data)
  show()
  await userEvent.click(await screen.findByRole('button', { name: 'Teams', exact: true }))
  const table = await screen.findByRole('table', { name: 'Scenario probabilities' })
  expect(table).toHaveTextContent('<1%')
  expect(table).toHaveTextContent('>99%')
  const row = within(table).getAllByRole('row').find(r => r.children[0].textContent.includes(B.displayName))
  expect(row.children[4]).toHaveTextContent(flag ? '<1%' : '0%')
  if (flag) expect(within(table).getByLabelText('Depends on scores')).toBeInTheDocument()
  else expect(within(row).queryByLabelText('Depends on scores')).not.toBeInTheDocument()
})

it('shows proven exact endpoints only for teams not dependent on scores', async () => {
  const data = result({ exact: true })
  data.conferences[0].seeds = []
  data.conferences[0].teams = [false, true].map((flag, i) => ({ ...data.conferences[0].teams[0], team: i ? B : A, dependsOnScores: flag, odds: { playoffs: 1, division: 0, oneSeed: .4 }, baseline: odds }))
  client.simulatePlayoffs.mockResolvedValue(data)
  show()
  await userEvent.click(await screen.findByRole('button', { name: 'Teams', exact: true }))
  const table = await screen.findByRole('table', { name: 'Scenario probabilities' })
  const rows = within(table).getAllByRole('row')
  const proven = rows.find(r => r.children[0].textContent.includes(A.displayName))
  const dependent = rows.find(r => r.children[0].textContent.includes(B.displayName))
  expect(proven.children[2]).toHaveTextContent('100%')
  expect(proven.children[3]).toHaveTextContent('0%')
  expect(dependent.children[2]).toHaveTextContent('>99%')
  expect(dependent.children[3]).toHaveTextContent('<1%')
})

it('lists final-week results in plain lists and says when there is nothing to list', async () => {
  const csv = vi.spyOn(exports, 'exportCsv').mockReturnValue('saved')
  const scenarios = { ...scenariosFixture.scenarios, assumes: 'No tie games; scores unknown', goals: {
    playoffs: { status: 'open', clinchedBy: [{ text: 'Bills win over the Jets' }, { text: 'Dolphins lose to the Jets' }], eliminatedBy: [{ text: 'Bills lose to the Jets' }] },
    division: { status: 'open', clinchedBy: [], eliminatedBy: [] },
    oneSeed: { status: 'out', clinchedBy: [], eliminatedBy: [] },
  } }
  client.getPlayoffPath.mockResolvedValue({ ...structuredClone(scenariosFixture), scenarios })
  showPath()
  const region = await screen.findByRole('region', { name: 'Final-week scenarios' })
  expect(within(region).getAllByRole('heading', { level: 3 }).map(h => h.textContent)).toEqual(['Clinch a playoff spot with any of these:', 'Eliminated from the playoffs with any of these:'])
  expect(within(region).getAllByRole('listitem').map(li => li.textContent)).toEqual(['Bills win over the Jets', 'Dolphins lose to the Jets', 'Bills lose to the Jets'])
  expect(region).toHaveTextContent('Division: still open, with no short list of results to show')
  expect(region).toHaveTextContent('No. 1 seed: out of reach')
  expect(region).toHaveTextContent(scenarios.assumes)
  expect(region).not.toHaveTextContent('—')
  expect(within(region).queryByRole('table')).not.toBeInTheDocument()
  formats(region)
  await userEvent.click(within(region).getByRole('button', { name: 'CSV' }))
  const spec = csv.mock.lastCall[0]
  expect(spec.rows.map(r => [r.goal, r.text, r.result])).toEqual([
    ['Playoffs', 'Clinch a playoff spot with any of these', 'Bills win over the Jets'],
    ['Playoffs', 'Clinch a playoff spot with any of these', 'Dolphins lose to the Jets'],
    ['Playoffs', 'Eliminated from the playoffs with any of these', 'Bills lose to the Jets'],
    ['Division', 'still open, with no short list of results to show', ''],
    ['No. 1 seed', 'out of reach', ''],
  ])
  expect(spec.notes).toEqual([scenarios.assumes])
  csv.mockRestore()
})

it('says a goal has no short way to clinch when only eliminating results are listed', async () => {
  const scenarios = { ...scenariosFixture.scenarios, goals: {
    playoffs: { status: 'in', clinchedBy: [], eliminatedBy: [] },
    division: { status: 'open', clinchedBy: [], eliminatedBy: [{ text: 'Bills lose to the Jets' }] },
    oneSeed: { status: 'out', clinchedBy: [], eliminatedBy: [] },
  } }
  client.getPlayoffPath.mockResolvedValue({ ...structuredClone(scenariosFixture), scenarios })
  showPath()
  const region = await screen.findByRole('region', { name: 'Final-week scenarios' })
  expect(region).toHaveTextContent('Playoffs: already clinched')
  expect(region).toHaveTextContent('Division: still open, with no short list of ways to clinch it')
  expect(within(region).getByRole('heading', { level: 3 })).toHaveTextContent('Out of the division race with any of these:')
})

it.each([[5, false], [6, true]])('warns that a list may be cut off only when it is full: %i entries', async (length, warned) => {
  const scenarios = { ...scenariosFixture.scenarios, goals: {
    playoffs: { status: 'open', clinchedBy: Array.from({ length }, (_, i) => ({ text: `Result ${i}` })), eliminatedBy: [] },
    division: { status: 'out', clinchedBy: [], eliminatedBy: [] },
    oneSeed: { status: 'out', clinchedBy: [], eliminatedBy: [] },
  } }
  client.getPlayoffPath.mockResolvedValue({ ...structuredClone(scenariosFixture), scenarios })
  showPath()
  const region = await screen.findByRole('region', { name: 'Final-week scenarios' })
  expect(within(region).queryByText(/may leave others out/) != null).toBe(warned)
})

it('hides final-week scenarios entirely when the response has null scenarios', async () => {
  client.getPlayoffPath.mockResolvedValue(pathFixture)
  showPath()
  expect(await screen.findByRole('heading', { name: 'The HOU are out' })).toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'Final-week scenarios' })).not.toBeInTheDocument()
  expect(within(screen.getByRole('table', { name: 'Chances by final record' })).getAllByRole('columnheader').map(h => h.textContent.trim())).toEqual(['Final record', 'How likely'])
  expect(screen.queryByText(/win out|Where could|root for/)).not.toBeInTheDocument()
  expect(screen.queryByRole('link', { name: /What-If/ })).not.toBeInTheDocument()
  expect(screen.getByText('Eliminated from the playoffs')).toBeInTheDocument()
})

it('lists records best first and leaves out goals that are already decided', async () => {
  const csv = vi.spyOn(exports, 'exportCsv').mockReturnValue('saved')
  const data = path()
  data.markers = { playoffs: 'clinched', division: 'eliminated', oneSeed: null }
  data.winsNeeded = [
    { finalWins: 10, record: '10-7', chance: 0.4, playoffs: 0.999, division: 0.001, oneSeed: 0 },
    { finalWins: 11, record: '11-6', chance: 0.6, playoffs: 1, division: 0, oneSeed: 1 },
  ]
  client.getPlayoffPath.mockResolvedValue(data)
  showPath()
  const table = await screen.findByRole('table', { name: 'Chances by final record' })
  expect(within(table).getAllByRole('row').map(r => [...r.cells].map(c => c.textContent.trim()))).toEqual([
    ['Final record', 'How likely', 'No. 1 seed'], ['11-6', '60%', '>99%'], ['10-7', '40%', '<1%'],
  ])
  await userEvent.click(within(table.parentElement.parentElement).getByRole('button', { name: 'CSV' }))
  expect(exports.toRows(csv.mock.lastCall[0]).slice(1)).toEqual([['11-6', '0.6', '1'], ['10-7', '0.4', '0']])
  csv.mockRestore()
})

it('drops win-out content once the team and the league have no games left', async () => {
  const data = path()
  data.remainingGames = 0
  data.markers = { playoffs: null, division: null, oneSeed: null }
  data.winOutRisks = []
  data.rootThisWeek = []
  client.getPlayoffPath.mockResolvedValue(data)
  showPath()
  expect(await screen.findByRole('heading', { name: `The ${A.displayName} are waiting on other results` })).toBeInTheDocument()
  expect(screen.getByRole('table', { name: `Where could the ${A.displayName} finish?` })).toBeInTheDocument()
  expect(screen.queryByText(/win out|root for/)).not.toBeInTheDocument()
  expect(screen.queryByRole('link', { name: /What-If/ })).not.toBeInTheDocument()
})

it('keeps the games to root for when a team has finished but others have not', async () => {
  const data = path()
  data.remainingGames = 0
  data.rootThisWeek = data.winOutRisks
  data.markers = { playoffs: null, division: null, oneSeed: null }
  client.getPlayoffPath.mockResolvedValue(data)
  showPath()
  expect(await screen.findByRole('region', { name: 'Who to root for this week' })).toBeInTheDocument()
  expect(screen.queryByText(/win out/)).not.toBeInTheDocument()
  expect(await screen.findByRole('link', { name: 'Try it in What-If: the results above go their way' })).toBeInTheDocument()
})

it('shows the final seed as settled once the regular season is over', async () => {
  const data = path()
  Object.assign(data, { remainingGames: 0, simulations: 0, winOutRisks: [], rootThisWeek: [], markers: { playoffs: 'clinched', division: 'eliminated', oneSeed: 'eliminated' } })
  data.ceiling = { bestSeed: 7, seedOdds: [0, 0, 0, 0, 0, 0, 1] }
  data.winsNeeded = [{ finalWins: 9, record: '9-8', chance: 1, playoffs: 1, division: 0, oneSeed: 0 }]
  client.getPlayoffPath.mockResolvedValue(data)
  showPath()
  expect(await screen.findByText('They finished as the No. 7 seed.')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'See the playoff bracket →' })).toHaveAttribute('href', '/playoffs?season=2')
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
})

it('treats a clinched No. 1 seed as settled', async () => {
  const data = path()
  Object.assign(data, { winOutRisks: [], markers: { playoffs: 'clinched', division: 'clinched', oneSeed: 'clinched' }, ceiling: { bestSeed: 1, seedOdds: [1, 0, 0, 0, 0, 0, 0] } })
  client.getPlayoffPath.mockResolvedValue(data)
  showPath()
  expect(await screen.findByRole('heading', { name: `The ${A.displayName} have the No. 1 seed` })).toBeInTheDocument()
  expect(screen.queryByRole('region', { name: /^What if/ })).not.toBeInTheDocument()
  const seeds = within(screen.getByRole('table', { name: /^Where could/ })).getAllByRole('row').slice(1)
  expect(seeds.map(r => r.cells[1].textContent)).toEqual(['100%', '0%', '0%', '0%', '0%', '0%', '0%', '0%'])
})
it('says so when no other game matters this week', async () => {
  const data = path()
  Object.assign(data, { winOutRisks: [], rootThisWeek: [], markers: { playoffs: null, division: null, oneSeed: null } })
  client.getPlayoffPath.mockResolvedValue(data)
  showPath()
  expect(await screen.findByText(`Just the ${A.displayName}. No other game this week moves their playoff chance by even 2 percentage points.`)).toBeInTheDocument()
  expect(await screen.findByRole('link', { name: `Try it in What-If: the ${A.displayName} win out` })).toBeInTheDocument()
})

it('pins the API-resolved season when copying a latest-season scenario', async () => {
  const user = userEvent.setup()
  const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
  client.getPlayoffRemaining.mockResolvedValue({ ...remainingFixture, season: 4, games })
  show('&v=1&picks=252h')
  await user.click(await screen.findByRole('button', { name: 'Copy link' }))
  expect(new URL(write.mock.calls[0][0]).searchParams.get('season')).toBe('4')
})

it('retries a busy scenario once and exposes a manual retry after the second 503', async () => {
  vi.useFakeTimers()
  client.simulatePlayoffs.mockRejectedValue({ response: { status: 503 } })
  show()
  await act(async () => {})
  await act(async () => vi.advanceTimersByTimeAsync(400))
  expect(client.simulatePlayoffs).toHaveBeenCalledTimes(1)
  await act(async () => vi.advanceTimersByTimeAsync(3001))
  expect(client.simulatePlayoffs).toHaveBeenCalledTimes(2)
  expect(screen.getByText('The server is busy. Try again')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  await act(async () => vi.advanceTimersByTimeAsync(10000))
  expect(client.simulatePlayoffs).toHaveBeenCalledTimes(2)
})

it('cancels the delayed busy retry when picks change', async () => {
  vi.useFakeTimers()
  client.simulatePlayoffs.mockRejectedValueOnce({ response: { status: 503 } })
  const view = show()
  await act(async () => {})
  await act(async () => vi.advanceTimersByTimeAsync(400))
  const signal = client.simulatePlayoffs.mock.calls[0][1]
  view.unmount()
  expect(signal.aborted).toBe(true)
  await act(async () => vi.advanceTimersByTimeAsync(5000))
  expect(client.simulatePlayoffs).toHaveBeenCalledTimes(1)
})

it('keeps the seed-distribution trigger uncovered when playoff elimination fills the Out overlay', async () => {
  const data = structuredClone(oddsFixture)
  const row = data.conferences.flatMap(conference => conference.teams).find(team => team.team.teamId === 1)
  row.odds.playoffs = 0
  row.seedOdds = row.seedOdds.map(() => 0)
  client.getPlayoffOdds.mockResolvedValue(data)
  client.getPlayoffClinch.mockResolvedValue({ teams: [{ team: row.team, playoffs: 'eliminated' }] })
  client.getPlayoffPicture.mockResolvedValue(pictureFixture)
  client.getPlayoffLeverage.mockResolvedValue({ games: [] })
  client.getPlayoffChampionship.mockResolvedValue({ teams: [] })
  client.getPlayoffOddsHistory.mockResolvedValue({ snapshots: [] })
  render(<MemoryRouter><PlayoffOutlook teamId={1} season={2} /></MemoryRouter>)
  const overlay = await screen.findByRole('img', { name: /^Out:/ })
  expect(overlay).toHaveStyle({ width: '100%' })
  expect(overlay).toHaveClass('pointer-events-none')
  expect(screen.getByRole('button', { name: 'Seed distribution details' })).toHaveAttribute('tabindex', '0')
})
