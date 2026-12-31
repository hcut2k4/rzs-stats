import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import PlayoffsPage from '../pages/PlayoffsPage'
import HomePage from '../pages/HomePage'
import GamesPage from '../pages/GamesPage'
import StandingsPage from '../pages/StandingsPage'
import Masthead from '../components/team/Masthead'
import PlayoffOutlook from '../components/team/PlayoffOutlook'
import { HISTORY_TIPS } from '../components/team/FranchiseHistory'
import * as client from '../api/client'
import * as exports from '../utils/exportTable'
import { clearLoadCache } from '../utils/useLoad'
import { isPlayoffView } from '../utils/playoffView'
import { playoffProgress, playoffRoundText, playoffRun } from '../utils/playoffRounds'
import { expectExportParity, recordingCanvas, semanticExportScope } from './exportParity'
import pictureFixture from './fixtures/playoffs/picture.json'
import oddsFixture from './fixtures/playoffs/odds.json'
import championshipFixture from './fixtures/playoffs/championship.json'

vi.mock('../api/client')
globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }

const afcSeeds = pictureFixture.conferences[0].seeds
const nfcSeeds = pictureFixture.conferences[1].seeds
const afcHunt = pictureFixture.conferences[0].hunt

const game = (round, conference, home, away, homeScore = null, awayScore = null) => ({
  round, conference, home, away, homeScore, awayScore, final: homeScore != null && awayScore != null,
})

const playoffPicture = (playoffGames = [], extra = {}) => ({
  ...structuredClone(pictureFixture),
  season: 2,
  throughWeek: 17,
  nextWeek: null,
  gamesPlayed: 272,
  gamesRemaining: 0,
  playoffGames,
  ...extra,
})

const midPlayoffGames = () => [
  game('WILD_CARD', 'AFC', afcSeeds[1].team, afcSeeds[6].team, 24, 17),
  game('WILD_CARD', 'AFC', afcSeeds[2].team, afcSeeds[5].team, 16, 21),
  game('WILD_CARD', 'AFC', afcSeeds[3].team, afcSeeds[4].team),
  game('WILD_CARD', 'NFC', nfcSeeds[1].team, nfcSeeds[6].team, 31, 14),
  game('WILD_CARD', 'NFC', nfcSeeds[2].team, nfcSeeds[5].team),
  game('WILD_CARD', 'NFC', nfcSeeds[3].team, nfcSeeds[4].team),
]

const postSuperBowlGames = () => [
  game('WILD_CARD', 'AFC', afcSeeds[1].team, afcSeeds[6].team, 24, 17),
  game('WILD_CARD', 'AFC', afcSeeds[2].team, afcSeeds[5].team, 27, 20),
  game('WILD_CARD', 'AFC', afcSeeds[3].team, afcSeeds[4].team, 21, 14),
  game('WILD_CARD', 'NFC', nfcSeeds[1].team, nfcSeeds[6].team, 31, 14),
  game('WILD_CARD', 'NFC', nfcSeeds[2].team, nfcSeeds[5].team, 28, 21),
  game('WILD_CARD', 'NFC', nfcSeeds[3].team, nfcSeeds[4].team, 17, 20),
  game('DIVISIONAL', 'AFC', afcSeeds[0].team, afcSeeds[3].team, 30, 17),
  game('DIVISIONAL', 'AFC', afcSeeds[1].team, afcSeeds[2].team, 24, 21),
  game('DIVISIONAL', 'NFC', nfcSeeds[0].team, nfcSeeds[4].team, 27, 13),
  game('DIVISIONAL', 'NFC', nfcSeeds[1].team, nfcSeeds[2].team, 20, 24),
  game('CONFERENCE', 'AFC', afcSeeds[0].team, afcSeeds[1].team, 28, 24),
  game('CONFERENCE', 'NFC', nfcSeeds[0].team, nfcSeeds[2].team, 31, 17),
  game('SUPER_BOWL', null, afcSeeds[0].team, nfcSeeds[0].team, 27, 20),
]

function Where() {
  return <div data-testid="where">{useLocation().search}</div>
}

async function drawText(spec) {
  const ctx = recordingCanvas()
  ctx.createLinearGradient = () => ({ addColorStop() {} })
  const panel = await spec.image.draw(ctx, spec.image.width ?? 900)
  await panel.draw(ctx)
  return ctx.log.filter(c => c.type === 'text').map(c => c.text).join(' ')
}

beforeEach(() => {
  vi.resetAllMocks()
  clearLoadCache()
  vi.stubGlobal('Image', class { set src(value) { queueMicrotask(() => this.onerror?.()) } })
  client.getSeasons.mockResolvedValue([0, 1, 2])
  client.getPlayoffClinch.mockResolvedValue({ teams: [] })
  client.getPlayoffOddsHistory.mockResolvedValue({ season: 2, snapshots: [] })
  client.getPlayoffCalibration.mockResolvedValue({ games: 0, buckets: [] })
})

describe('playoff view helpers', () => {
  it('activates playoff view only when gamesRemaining is 0 and gamesPlayed > 0', () => {
    expect(isPlayoffView(null)).toBe(false)
    expect(isPlayoffView({ gamesRemaining: 32, gamesPlayed: 240 })).toBe(false)
    expect(isPlayoffView({ gamesRemaining: 0, gamesPlayed: 0 })).toBe(false)
    expect(isPlayoffView({ gamesRemaining: 0, gamesPlayed: 272 })).toBe(true)
  })

  it('summarizes playoff round progress before wild card, mid-playoffs, after Super Bowl and past seasons without data', () => {
    expect(playoffRoundText([], false)).toBe('Wild Card round next · matchups not posted yet')
    expect(playoffRoundText([], true)).toBe('No playoff games recorded')
    expect(playoffRoundText(midPlayoffGames(), false)).toBe('Wild Card round · 3 of 6 games final')
    const allWcFinal = midPlayoffGames().map(g => ({ ...g, homeScore: g.homeScore ?? 20, awayScore: g.awayScore ?? 10, final: true }))
    expect(playoffProgress(allWcFinal).round).toBe('DIVISIONAL')
    expect(playoffRoundText(allWcFinal, false)).toBe('Divisional round next · matchups not posted yet')
    expect(playoffRoundText(postSuperBowlGames(), false)).toBe(`Season complete · ${afcSeeds[0].team.displayName} won the Super Bowl`)
  })

  it('keeps the earliest incomplete round when a later round is posted, skipping only if a later round has a final', () => {
    const withDivPosted = [...midPlayoffGames(), game('DIVISIONAL', 'AFC', afcSeeds[0].team, afcSeeds[5].team)]
    expect(playoffProgress(withDivPosted)).toMatchObject({ round: 'WILD_CARD', final: 3, total: 6 })
    expect(playoffRoundText(withDivPosted, false)).toBe('Wild Card round · 3 of 6 games final')

    const withDivFinal = [...midPlayoffGames(), game('DIVISIONAL', 'AFC', afcSeeds[0].team, afcSeeds[5].team, 28, 17)]
    expect(playoffProgress(withDivFinal)).toMatchObject({ round: 'DIVISIONAL', final: 1, total: 4 })
    expect(playoffRoundText(withDivFinal, false)).toBe('Divisional round · 1 of 4 games final')
  })

  it('describes each team playoff run across stages', () => {
    const preWc = playoffPicture([])
    expect(playoffRun(preWc, afcSeeds[0].team.teamId)).toBe('First-round bye · Next: Divisional')
    expect(playoffRun(preWc, afcSeeds[1].team.teamId)).toBe('Next: Wild Card')
    expect(playoffRun(preWc, afcHunt[0].team.teamId)).toBe('Missed the playoffs')
    expect(playoffRun(preWc, afcSeeds[1].team.teamId, true)).toBe('Made the playoffs')

    const mid = playoffPicture([
      ...midPlayoffGames(),
      game('DIVISIONAL', 'AFC', afcSeeds[0].team, afcSeeds[5].team),
    ])
    expect(playoffRun(mid, afcSeeds[2].team.teamId)).toBe(`Lost in Wild Card, 16–21 vs ${afcSeeds[5].team.displayName}`)
    expect(playoffRun(mid, afcSeeds[5].team.teamId)).toBe(`Next: @ ${afcSeeds[0].team.displayName}, Divisional`)
    expect(playoffRun(mid, afcSeeds[1].team.teamId)).toBe(`Won Wild Card, 24–17 vs ${afcSeeds[6].team.displayName}`)

    const after = playoffPicture(postSuperBowlGames())
    expect(playoffRun(after, afcSeeds[0].team.teamId)).toBe('Champions')
    expect(playoffRun(after, nfcSeeds[0].team.teamId)).toBe(`Lost in Super Bowl, 20–27 vs ${afcSeeds[0].team.displayName}`)
  })
})

describe('PlayoffsPage playoff view (items 1, 2, 3)', () => {
  it('names the current round, moves bracket above seed tables, and hides Leverage and What-If before Wild Card', async () => {
    client.getPlayoffPicture.mockResolvedValue(playoffPicture([]))
    render(<MemoryRouter initialEntries={['/playoffs?tab=leverage']}><PlayoffsPage /><Where /></MemoryRouter>)
    await screen.findByText('Season 105 · Wild Card round next · matchups not posted yet')
    expect(screen.queryByText(/If the season ended today/i)).not.toBeInTheDocument()
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('tab=picture'))
    expect(screen.queryByRole('tab', { name: 'Leverage' })).not.toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'What-If' })).not.toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Picture', selected: true })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Probability' })).toBeInTheDocument()

    const bracket = screen.getByRole('heading', { name: 'Playoff bracket' })
    const afcTable = screen.getByRole('table', { name: 'AFC playoff picture' })
    expect(bracket.compareDocumentPosition(afcTable) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('redirects ?tab=whatif to Picture with the bracket mid-playoffs and after Super Bowl', async () => {
    client.getPlayoffPicture.mockResolvedValue(playoffPicture(midPlayoffGames()))
    const { unmount } = render(<MemoryRouter initialEntries={['/playoffs?tab=whatif']}><PlayoffsPage /><Where /></MemoryRouter>)
    await screen.findByText('Season 105 · Wild Card round · 3 of 6 games final')
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('tab=picture'))
    expect(screen.getByRole('heading', { name: 'Playoff bracket' })).toBeInTheDocument()
    unmount()

    clearLoadCache()
    client.getPlayoffPicture.mockResolvedValue(playoffPicture(postSuperBowlGames()))
    render(<MemoryRouter initialEntries={['/playoffs?tab=whatif']}><PlayoffsPage /><Where /></MemoryRouter>)
    await screen.findByText(`Season 105 · Season complete · ${afcSeeds[0].team.displayName} won the Super Bowl`)
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('tab=picture'))
  })

  it('handles a past season with no playoff games recorded', async () => {
    client.getPlayoffPicture.mockResolvedValue(playoffPicture([], { season: 0 }))
    render(<MemoryRouter initialEntries={['/playoffs?season=0']}><PlayoffsPage /></MemoryRouter>)
    await screen.findByText('Season 103 · No playoff games recorded')
    expect(screen.queryByText(/If the season ended today/i)).not.toBeInTheDocument()
  })

  it('trims Probability tab to playoff teams and round/title columns sorted by Title, with export parity', async () => {
    const pic = playoffPicture(midPlayoffGames())
    const odds = { ...structuredClone(oddsFixture), season: 2, nextWeek: null }
    const champ = structuredClone(championshipFixture)
    champ.teams.forEach(t => { t.champion = 0.01; t.final = 0.05; t.conferenceFinal = 0.1; t.round2 = 0.5 })
    const topAfc = champ.teams.find(t => t.team.teamId === afcSeeds[2].team.teamId)
    Object.assign(topAfc, { round2: 1, conferenceFinal: 0.7, final: 0.5, champion: 0.35, proven: ['playoffs', 'round2'] })
    const secondAfc = champ.teams.find(t => t.team.teamId === afcSeeds[0].team.teamId)
    Object.assign(secondAfc, { round2: 1, conferenceFinal: 0.6, final: 0.4, champion: 0.25, proven: ['playoffs', 'round2'] })

    client.getPlayoffPicture.mockResolvedValue(pic)
    client.getPlayoffOdds.mockResolvedValue(odds)
    client.getPlayoffChampionship.mockResolvedValue(champ)

    const csv = vi.spyOn(exports, 'exportCsv').mockReturnValue('saved')
    const { container } = render(<MemoryRouter initialEntries={['/playoffs?tab=probability']}><PlayoffsPage /></MemoryRouter>)
    const table = await screen.findByRole('table', { name: 'AFC playoff probability' })
    const headers = within(table).getAllByRole('columnheader').map(th => th.textContent.replace(/[▲▼]/g, '').trim())
    expect(headers).toEqual(['Team', 'Record', 'Reach round 2', 'Conference final', 'Conf. title', 'Title'])
    expect(within(table).getByRole('columnheader', { name: /Title/ })).toHaveTextContent('▼')
    expect(screen.queryByText('Division winners')).not.toBeInTheDocument()

    const bodyRows = within(table).getAllByRole('row').slice(1)
    expect(bodyRows).toHaveLength(7)
    expect(bodyRows[0]).toHaveTextContent(afcSeeds[2].team.displayName)
    expect(bodyRows[1]).toHaveTextContent(afcSeeds[0].team.displayName)
    expect(within(table).queryByText(afcHunt[0].team.displayName)).not.toBeInTheDocument()

    const afcSection = screen.getByRole('region', { name: 'AFC probability' })
    await userEvent.click(within(afcSection).getByRole('button', { name: 'CSV' }))
    const spec = csv.mock.lastCall[0]
    expect(spec.cols.map(c => c.label)).toEqual(['Team', 'Record', 'Reach round 2', 'Conference final', 'Conf. title', 'Title'])
    await expectExportParity({ surface: 'odds-conference', container, spec, scope: afcSection })
    csv.mockRestore()
  })

  it('waits for championship data before rendering Probability tables or exports in playoff view', async () => {
    let resolveChamp
    client.getPlayoffPicture.mockResolvedValue(playoffPicture(midPlayoffGames()))
    client.getPlayoffOdds.mockResolvedValue({ ...structuredClone(oddsFixture), season: 2, nextWeek: null })
    client.getPlayoffChampionship.mockReturnValue(new Promise(resolve => { resolveChamp = resolve }))

    render(<MemoryRouter initialEntries={['/playoffs?tab=probability']}><PlayoffsPage /></MemoryRouter>)
    await waitFor(() => expect(client.getPlayoffChampionship).toHaveBeenCalled())
    expect(screen.getByText('Loading…')).toBeInTheDocument()
    expect(screen.queryByRole('table', { name: 'AFC playoff probability' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'CSV' })).not.toBeInTheDocument()

    resolveChamp(structuredClone(championshipFixture))
    expect(await screen.findByRole('table', { name: 'AFC playoff probability' })).toBeInTheDocument()
  })
})

describe('HomePage playoff view (item 4)', () => {
  const mkUpcoming = (id, week, prob) => ({
    gameId: id, season: 2, week,
    homeTeam: { teamId: id * 2, abbrName: `H${id}`, displayName: `Home${id}` },
    awayTeam: { teamId: id * 2 + 1, abbrName: `A${id}`, displayName: `Away${id}` },
    homeWinProbability: prob, awayWinProbability: 1 - prob,
  })

  beforeEach(() => {
    client.getStandings.mockResolvedValue([])
    client.getQbLeaderboard.mockResolvedValue([])
    client.getEfficiency.mockResolvedValue([])
    client.getWeeklyTrends.mockResolvedValue([])
    client.getEloHistory.mockResolvedValue([])
    client.getEloRatings.mockResolvedValue([])
  })

  it('shows latest playoff round results and all 6 unplayed Wild Card games in Best Games Ahead', async () => {
    client.getPlayoffPicture.mockResolvedValue(playoffPicture(midPlayoffGames()))
    client.getAvailableWeeks.mockImplementation((s, stage) => Promise.resolve(stage === 2 ? [18] : [0, 17]))
    client.getGames.mockResolvedValue([
      { gameId: 90, awayTeam: afcSeeds[6].team, homeTeam: afcSeeds[1].team, awayScore: 17, homeScore: 24, status: 2 },
    ])
    client.getEloUpcoming.mockResolvedValue([
      mkUpcoming(1, 18, 0.51), mkUpcoming(2, 18, 0.53), mkUpcoming(3, 18, 0.55),
      mkUpcoming(4, 18, 0.57), mkUpcoming(5, 18, 0.59), mkUpcoming(6, 18, 0.62),
      mkUpcoming(7, 19, 0.50),
    ])

    const csv = vi.spyOn(exports, 'exportCsv').mockReturnValue('saved')
    render(<MemoryRouter><HomePage /></MemoryRouter>)
    await screen.findByText('Latest results — Wild Card.')
    await screen.findByText('Every unplayed game in the Wild Card round, closest first.')
    const bestCard = screen.getByRole('region', { name: 'Best Games Ahead' })
    expect(within(bestCard).getAllByText('WC')).toHaveLength(6)
    expect(within(bestCard).queryByText('DIV')).not.toBeInTheDocument()

    await userEvent.click(within(bestCard).getByRole('button', { name: 'CSV' }))
    const spec = csv.mock.lastCall[0]
    expect(spec.rows).toHaveLength(6)
    await expectExportParity({
      surface: 'home-games', container: bestCard, spec, scope: bestCard,
      rowless: 'Rows are unlabeled grid rows; every exported row cell is checked below.',
      ignore: [{ pattern: /^Saved$/, reason: 'Transient export confirmation message.' }],
    })
    for (const [, away, home, favored, , outlook] of exports.toRows(spec).slice(1)) {
      for (const cell of [away, home, favored, outlook]) expect(bestCard).toHaveTextContent(cell)
    }
    csv.mockRestore()
  })

  it('falls back to Week 18 results before Wild Card games are played, and shows Super Bowl after', async () => {
    client.getPlayoffPicture.mockResolvedValue(playoffPicture([]))
    client.getAvailableWeeks.mockImplementation((s, stage) => Promise.resolve(stage === 2 ? [] : [0, 17]))
    client.getGames.mockResolvedValue([{ gameId: 1, awayTeam: afcSeeds[1].team, homeTeam: afcSeeds[0].team, awayScore: 10, homeScore: 20, status: 2 }])
    client.getEloUpcoming.mockResolvedValue([])

    const { unmount } = render(<MemoryRouter><HomePage /></MemoryRouter>)
    await screen.findByText('Latest results — Week 18.')
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Best Games Ahead' })).not.toBeInTheDocument())
    unmount()

    client.getPlayoffPicture.mockResolvedValue(playoffPicture(postSuperBowlGames()))
    client.getAvailableWeeks.mockImplementation((s, stage) => Promise.resolve(stage === 2 ? [18, 19, 20, 22] : [0, 17]))
    render(<MemoryRouter><HomePage /></MemoryRouter>)
    await screen.findByText('Latest results — Super Bowl.')
  })

  it('filters unplayed 0-0 playoff games from Home results and fetches picture and weeks in parallel', async () => {
    let resolvePicture
    client.getPlayoffPicture.mockReturnValue(new Promise(resolve => { resolvePicture = resolve }))
    client.getAvailableWeeks.mockImplementation((s, stage) => Promise.resolve(stage === 2 ? [18] : [0, 17]))
    client.getGames.mockResolvedValue([
      { gameId: 90, awayTeam: afcSeeds[6].team, homeTeam: afcSeeds[1].team, awayScore: 17, homeScore: 24, status: 2 },
      { gameId: 91, awayTeam: afcSeeds[4].team, homeTeam: afcSeeds[3].team, awayScore: 0, homeScore: 0, status: 1 },
    ])
    client.getEloUpcoming.mockResolvedValue([])

    render(<MemoryRouter><HomePage /></MemoryRouter>)
    await waitFor(() => {
      expect(client.getPlayoffPicture).toHaveBeenCalled()
      expect(client.getAvailableWeeks).toHaveBeenCalledWith(2, 1)
      expect(client.getAvailableWeeks).toHaveBeenCalledWith(2, 2)
    })

    resolvePicture(playoffPicture(midPlayoffGames()))
    const gamesCard = (await screen.findByText('Latest results — Wild Card.')).closest('a')
    expect(within(gamesCard).getByText('24')).toBeInTheDocument()
    expect(within(gamesCard).getByText('17')).toBeInTheDocument()
    expect(within(gamesCard).queryByText(afcSeeds[3].team.abbrName)).not.toBeInTheDocument()
    expect(within(gamesCard).queryByText('0')).not.toBeInTheDocument()
  })
})

describe('GamesPage playoff view (item 5)', () => {
  it('opens on the latest playoff round by default and lets the user switch to regular season', async () => {
    client.getPlayoffPicture.mockResolvedValue(playoffPicture(postSuperBowlGames()))
    client.getAvailableWeeks.mockImplementation((s, stage) => Promise.resolve(stage === 2 ? [18, 19, 20, 22] : [0, 17]))
    client.getGames.mockResolvedValue([{ gameId: 99, awayTeam: nfcSeeds[0].team, homeTeam: afcSeeds[0].team, awayScore: 20, homeScore: 27, status: 2 }])

    render(<MemoryRouter><GamesPage /></MemoryRouter>)
    await screen.findByText('Season 105 · Playoffs · Super Bowl')
    expect(client.getGames).toHaveBeenCalledWith(2, 2, 22)

    const selects = screen.getAllByRole('combobox')
    await userEvent.selectOptions(selects[1], '1')
    await screen.findByText('Season 105 · Regular season · Week 18')
    expect(client.getGames).toHaveBeenLastCalledWith(2, 1, 17)
  })

  it('falls back to regular season when no playoff weeks are completed yet', async () => {
    client.getPlayoffPicture.mockResolvedValue(playoffPicture([]))
    client.getAvailableWeeks.mockImplementation((s, stage) => Promise.resolve(stage === 2 ? [] : [0, 17]))
    client.getGames.mockResolvedValue([{ gameId: 1, awayTeam: afcSeeds[1].team, homeTeam: afcSeeds[0].team, awayScore: 10, homeScore: 20, status: 2 }])

    render(<MemoryRouter><GamesPage /></MemoryRouter>)
    await screen.findByText('Season 105 · Regular season · Week 18')
  })

  it('shows dashes and exports empty scores for unplayed status < 2 games, and resets cleanly on season change without duplicate playoff week fetches', async () => {
    const csv = vi.spyOn(exports, 'exportCsv').mockReturnValue('saved')
    let resolveSeason1Picture
    client.getPlayoffPicture.mockImplementation(s => s === 2
      ? Promise.resolve(playoffPicture(postSuperBowlGames(), { season: 2 }))
      : new Promise(resolve => { resolveSeason1Picture = resolve }))
    client.getAvailableWeeks.mockImplementation((s, stage) => Promise.resolve(stage === 2 ? (s === 2 ? [18, 22] : [18, 19]) : [0, 17]))
    client.getGames.mockImplementation((s, stage, week) => Promise.resolve([
      { gameId: 100 + s, awayTeam: nfcSeeds[0].team, homeTeam: afcSeeds[0].team, awayScore: 0, homeScore: 0, status: 1, simmed: false },
    ]))

    render(<MemoryRouter><GamesPage /></MemoryRouter>)
    await screen.findByText('Season 105 · Playoffs · Super Bowl')
    expect(client.getAvailableWeeks.mock.calls.filter(([s, st]) => s === 2 && st === 2)).toHaveLength(1)
    expect(screen.queryByText('0')).not.toBeInTheDocument()
    expect(screen.getAllByText('–')).toHaveLength(2)

    await userEvent.click(screen.getByRole('button', { name: 'CSV' }))
    const row = exports.toRows(csv.mock.lastCall[0])[1]
    expect(row[1]).toBe('')
    expect(row[2]).toBe('')

    await userEvent.selectOptions(screen.getAllByRole('combobox')[0], '1')
    expect(screen.queryByText('No games found for this week.')).not.toBeInTheDocument()
    expect(client.getGames).not.toHaveBeenCalledWith(1, 2, 22)

    resolveSeason1Picture(playoffPicture(midPlayoffGames(), { season: 1 }))
    await screen.findByText('Season 104 · Playoffs · Divisional')
    expect(client.getGames).toHaveBeenCalledWith(1, 2, 19)
    expect(client.getAvailableWeeks.mock.calls.filter(([s, st]) => s === 1 && st === 2)).toHaveLength(1)
    csv.mockRestore()
  })
})

describe('Team Masthead and PlayoffOutlook playoff view (items 6, 7)', () => {
  const team = { ...afcSeeds[2].team, cityName: 'Buffalo', conference: 'AFC', division: 'AFC East' }

  it('shows the team playoff run in Masthead and exports it', async () => {
    const pic = playoffPicture(midPlayoffGames())
    client.getPlayoffPicture.mockResolvedValue(pic)
    client.getPlayoffOdds.mockResolvedValue({ ...structuredClone(oddsFixture), season: 2, nextWeek: null })

    const csv = vi.spyOn(exports, 'exportCsv').mockReturnValue('saved')
    const { container } = render(<MemoryRouter><Masthead team={team} season={2} seasons={[0, 1, 2]} onSeason={() => {}} kpis={[{ label: 'Record', value: '11-6' }]} /></MemoryRouter>)
    const expectedRun = `Lost in Wild Card, 16–21 vs ${afcSeeds[5].team.displayName}`
    await screen.findByText(expectedRun)

    await userEvent.click(screen.getByRole('button', { name: 'CSV' }))
    const spec = csv.mock.lastCall[0]
    await expectExportParity({ surface: 'team-profile', container, spec, scope: semanticExportScope(container.querySelector('dl')) })
    expect(exports.csvText(spec)).toContain(expectedRun)
    expect(await drawText(spec)).toContain(expectedRun)
    csv.mockRestore()
  })

  it('hides dial, seed bar and seed distribution in PlayoffOutlook, uses past tense, links to bracket, and matches PNG/exports', async () => {
    const pic = playoffPicture(midPlayoffGames())
    const odds = { ...structuredClone(oddsFixture), season: 2, nextWeek: null }
    const champ = structuredClone(championshipFixture)
    client.getPlayoffPicture.mockResolvedValue(pic)
    client.getPlayoffOdds.mockResolvedValue(odds)
    client.getPlayoffChampionship.mockResolvedValue(champ)
    client.getPlayoffClinch.mockResolvedValue({ teams: [{ team: afcSeeds[2].team, playoffs: 'clinched', division: 'clinched' }] })

    const csv = vi.spyOn(exports, 'exportCsv').mockReturnValue('saved')
    const { container } = render(<MemoryRouter><PlayoffOutlook teamId={afcSeeds[2].team.teamId} team={team} season={2} /></MemoryRouter>)
    const story = await screen.findByText(/Finished \d+-\d+ as the 3rd seed \(division winner\)\./)
    expect(screen.queryByTestId('playoff-gauge')).not.toBeInTheDocument()
    expect(screen.queryByText(/currently a/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/If the season ended today/i)).not.toBeInTheDocument()
    expect(screen.queryByText('Division winners')).not.toBeInTheDocument()
    expect(screen.queryByRole('table', { name: 'Seed distribution data' })).not.toBeInTheDocument()
    expect(screen.getByLabelText('Title probability funnel')).toBeInTheDocument()

    expect(screen.queryByRole('link', { name: /Path to the playoffs/ })).not.toBeInTheDocument()
    const bracketLink = screen.getByRole('link', { name: /Playoff bracket/ })
    expect(bracketLink).toHaveAttribute('href', '/playoffs?season=2')

    const exportButtons = screen.getAllByRole('button', { name: 'CSV' })
    await userEvent.click(exportButtons[0])
    const spec = csv.mock.lastCall[0]
    expect(spec.cols.some(c => c.label === 'Seed 1' || c.label === 'Out')).toBe(false)
    await expectExportParity({
      surface: 'team-outlook', container, spec, scope: story.parentElement,
      rowless: 'Title funnel is checked via the data table; this checks summary/context parity.',
      ignore: [{ pattern: /^Final seed:/, reason: 'The structured current seed/status column carries this position.' }],
    })
    const png = await drawText(spec)
    expect(png).toContain('Playoff bracket →')
    expect(png).not.toContain('Path to the playoffs')
    expect(png).not.toContain('Playoff probability')
    expect(png).not.toContain('Division winners')
    expect(png).not.toContain('Out:')
    csv.mockRestore()
  })
})

describe('Standings SoS and FranchiseHistory wording in playoff view (review items 5, 6)', () => {
  it('treats the latest season as finished on Standings and Strength of Schedule when no regular-season games remain', async () => {
    const standingsRow = {
      teamId: 1, displayName: 'Bills', cityName: 'Buffalo', abbrName: 'BUF', conference: 'AFC', division: 'AFC East',
      wins: 11, losses: 6, ties: 0, gamesPlayed: 17, winPct: 0.647, pythagoreanPat: 0.62, winDiff: 0.5,
      pointsFor: 420, pointsAgainst: 340, oppPyPatCurr: 0.51, oppPyPatRemainingCurr: null, oppPyPatTotalCurr: 0.51,
      oppPyPatPrev: 0.50, oppPyPatRemainingPrev: null, oppPyPatTotalPrev: 0.50,
    }
    client.getPlayoffPicture.mockResolvedValue(playoffPicture(midPlayoffGames()))
    client.getStandings.mockResolvedValue([standingsRow])
    client.getAvailableWeeks.mockResolvedValue([0, 17])

    const { unmount } = render(<MemoryRouter initialEntries={['/standings']}><StandingsPage /></MemoryRouter>)
    await screen.findByRole('link', { name: /Buffalo Bills/ })
    await waitFor(() => expect(screen.queryByRole('columnheader', { name: /Left/ })).not.toBeInTheDocument())
    expect(screen.getByRole('columnheader', { name: /SoS/ })).toBeInTheDocument()
    unmount()

    render(<MemoryRouter initialEntries={['/standings?tab=sos']}><StandingsPage /></MemoryRouter>)
    await screen.findByText('Season 105 is finished, so there is no schedule left to compare.')
  })

  it('describes empty FranchiseHistory Playoffs cell as no completed playoff games recorded', () => {
    expect(HISTORY_TIPS.playoffs).toContain('no completed playoff games are recorded')
    expect(HISTORY_TIPS.playoffs).not.toContain('missed the playoffs')
  })
})
