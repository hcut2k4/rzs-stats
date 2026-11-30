import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import App from '../App'
import * as client from '../api/client'
import { clearLoadCache } from '../utils/useLoad'
import picture from './fixtures/playoffs/picture.json'
import odds from './fixtures/playoffs/odds.json'
import championship from './fixtures/playoffs/championship-preplayoff.json'
import clinch from './fixtures/playoffs/clinch.json'
import leverage from './fixtures/playoffs/leverage.json'
import path from './fixtures/playoffs/path.json'
import remaining from './fixtures/playoffs/remaining.json'
import history from './fixtures/playoffs/odds-history.json'
import simulation from './fixtures/playoffs/simulate.json'

vi.mock('../api/client')

globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
window.scrollTo = () => {}

const team = picture.conferences[0].seeds[0].team
const standing = { ...team, cityName: 'City', conference: 'AFC', division: 'AFC East', wins: 2, losses: 1, ties: 0, gamesPlayed: 3, winPct: 2 / 3, pointsFor: 60, pointsAgainst: 50, pythagoreanPat: .6, winDiff: .2, oppPyPatPrev: .5, oppPyPatCurr: .55 }
const side = { drives: 30, plays: 100, pointsPerDrive: 2, pointsPerPlay: .4, yardsPerPlay: 5, seriesRate: .7, thirdDownRate: .4, redZoneTdRate: .5, giveawayRate: .1, sackRate: .06 }
const ratings = { ...team, elo: 1520, rank: 1, change: 10, rankChange: 1, gamesCounted: 3 }
const qb = { rosterId: '9', playerName: 'Test Passer', teamAbbr: team.abbrName, qualified: true, rank: 1, gamesPlayed: 3, passAtt: 60, tanya: 7, anya: 6, rushValue: 1 }

beforeEach(() => {
  vi.resetAllMocks()
  clearLoadCache()
  for (const value of Object.values(client)) if (vi.isMockFunction(value)) value.mockResolvedValue([])
  client.getSeasons.mockResolvedValue([picture.season])
  client.getAvailableWeeks.mockResolvedValue([0])
  client.getStandings.mockResolvedValue([standing])
  client.getEfficiency.mockResolvedValue([{ ...team, games: 3, offense: side, defense: side, netPointsPerDrive: 0 }])
  client.getSeasonTrends.mockResolvedValue([{ seasonIndex: picture.season, standings: [standing] }])
  client.getWeeklyTrends.mockResolvedValue([{ weekIndex: 0, standings: [standing] }])
  const other = { teamId: -1, abbrName: 'DAL', displayName: 'Cowboys' }
  const game = { gameId: 1, season: picture.season, week: 0, homeTeam: team, awayTeam: other, homeScore: 20, awayScore: 10, status: 2, homeWinProbability: .6, awayWinProbability: .4, homePregameElo: 1520, awayPregameElo: 1480, homePostgameElo: 1530, awayPostgameElo: 1470, margin: 10, movMultiplier: 1, pointsMoved: 10 }
  client.getGames.mockResolvedValue([game])
  client.getEloGames.mockResolvedValue([game])
  client.getEloUpcoming.mockResolvedValue([{ ...game, gameId: 2, homeElo: 1530, awayElo: 1470 }])
  client.getEloRatings.mockResolvedValue([ratings])
  client.getEloMatchup.mockResolvedValue({ eloA: 1520, eloB: 1480, teamAWinProbability: .6, teamBWinProbability: .4 })
  client.getEloHistory.mockResolvedValue([{ teamId: team.teamId, season: picture.season, week: 0, endElo: 1520, startElo: 1500, change: 20, rank: 1 }])
  client.getPublicEloConfig.mockResolvedValue({ marginCap: 14, homeFieldAdvantage: 50, movEnabled: true })
  client.getQbLeaderboard.mockResolvedValue([qb])
  client.getQbMovement.mockResolvedValue({ risers: [], fallers: [], series: [], weeks: [] })
  client.getPlayoffPicture.mockResolvedValue(picture)
  client.getPlayoffOdds.mockResolvedValue(odds)
  client.getPlayoffChampionship.mockResolvedValue(championship)
  client.getPlayoffClinch.mockResolvedValue(clinch)
  client.getPlayoffLeverage.mockResolvedValue(leverage)
  client.getPlayoffPath.mockResolvedValue(path)
  client.getPlayoffRemaining.mockResolvedValue(remaining)
  client.simulatePlayoffs.mockResolvedValue(simulation)
  client.getPlayoffOddsHistory.mockResolvedValue(history)
  client.getPublicSyncStatus.mockResolvedValue(null)
  client.getEloConfig.mockResolvedValue({ initialRating: 1500, k: 25, divisor: 400, movEnabled: true, marginCap: 28, homeFieldAdvantage: 0, offseasonRetention: .78 })
  client.getAdminStatus.mockResolvedValue({ pipeline: {}, qb: {}, warm: {}, settings: { intervalMinutes: 0 } })
})
afterEach(cleanup)

const routes = ['/', '/standings', '/standings?tab=history', '/standings?tab=weekly', '/teams', `/teams/${team.abbrName}`, '/elo', '/elo?tab=history', '/elo?tab=matchup', '/elo?tab=games', '/games', '/qb', '/qb?tab=movement', '/efficiency', '/efficiency?tab=offense', '/efficiency?tab=defense', '/playoffs', '/playoffs?tab=probability', '/playoffs?tab=leverage', '/playoffs?tab=whatif', `/playoffs/${team.abbrName}`, '/about', '/changelog', '/admin']

it.each(routes)('allows only named control titles and no nested tip triggers on %s', async route => {
  render(<MemoryRouter initialEntries={[route]}><App /></MemoryRouter>)
  await act(async () => {})
  await waitFor(() => expect(screen.queryAllByText(/^(Loading(?:…|\.\.\.| )|Simulating scenario…)/)).toHaveLength(0))
  for (const node of document.querySelectorAll('[title]')) {
    const title = node.getAttribute('title')
    expect(node.matches('button, a')).toBe(true)
    if (!node.matches('a[href^="/teams/"]')) expect(title).toMatch(/^(Switch to .* mode|.* on NeonSportz|Copy an image of this chart|Download every row|Copy an image of this table|Copy this table)/)
    expect(node.getAttribute('aria-label') || node.textContent).toBeTruthy()
  }
  expect(document.querySelector('a .info-tip, button .info-tip, label .info-tip')).toBeNull()
  for (const trigger of document.querySelectorAll('.info-tip')) expect(trigger).toHaveAccessibleName()
  for (const meter of screen.queryAllByRole('meter')) {
    expect(meter.closest('.info-tip')).toBeNull()
    expect(meter).toHaveAttribute('aria-valuenow')
  }
})

it('keeps column header descriptions in the corresponding table Guide', async () => {
  const user = userEvent.setup()
  for (const route of ['/standings', '/standings?tab=history', '/elo', '/elo?tab=games', '/playoffs?view=table', '/playoffs?tab=probability', '/qb', '/efficiency', `/teams/${team.abbrName}`]) {
    const view = render(<MemoryRouter initialEntries={[route]}><App /></MemoryRouter>)
    await act(async () => {})
    await waitFor(() => expect(screen.queryAllByText('Loading…', { exact: true })).toHaveLength(0))
    await waitFor(() => expect(screen.getAllByRole('button', { name: /Guide/ }).length).toBeGreaterThan(0))
    for (const table of screen.getAllByRole('table')) {
      const buttons = [...table.querySelectorAll('thead [aria-describedby]')]
      if (!buttons.length) continue
      const guide = screen.getAllByRole('button', { name: /Guide/ }).filter(g => g.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).at(-1)
      await user.click(guide)
      for (const button of buttons) {
        const desc = document.getElementById(button.getAttribute('aria-describedby')).textContent
        expect(screen.getByRole('dialog')).toHaveTextContent(desc)
      }
      await user.keyboard('{Escape}')
    }
    view.unmount()
  }
})

it('keeps QB labels connected to controls beside their tips', async () => {
  const user = userEvent.setup()
  render(<MemoryRouter initialEntries={['/qb']}><App /></MemoryRouter>)
  await act(async () => {})
  await user.click(screen.getByText('Min att', { exact: true }))
  expect(screen.getByLabelText('Min att')).toHaveFocus()
  await user.click(screen.getByLabelText('Show unqualified (below the attempt minimum)'))
  expect(screen.getByLabelText('Show unqualified (below the attempt minimum)')).toBeChecked()
  await user.click(screen.getByRole('tab', { name: 'Movement' }))
  await user.click(screen.getByText('Compare with', { exact: true }))
  expect(screen.getByLabelText('Compare with')).toHaveFocus()
})
