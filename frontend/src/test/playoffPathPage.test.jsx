import { render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { vi } from 'vitest'
import * as client from '../api/client'
import PlayoffPathPage from '../pages/PlayoffPathPage'
import { clearLoadCache } from '../utils/useLoad'
import { expectExportParity, rowsScope } from './exportParity'
import settledFixture from './fixtures/playoffs/path-scenarios.json'

const { captured } = vi.hoisted(() => ({ captured: [] }))
vi.mock('../api/client')
vi.mock('../components/ExportMenu', () => ({ default: ({ spec }) => { captured.push(spec); return null } }))

const team = (teamId, displayName) => ({ teamId, abbrName: displayName.slice(0, 3).toUpperCase(), displayName })
const [US, LEAD, LAST, OUT, FOE, OTHER] = ['Ravens', 'Browns', 'Bengals', 'Steelers', 'Jets', 'Bills'].map((n, i) => team(i + 1, n))
const game = (gameId, week, home, away, homeWinProb = .4) => ({ gameId, week, home, away, homeWinProb })
const row = (t, extra) => ({ team: t, division: 'AFC North', ties: 0, reasons: [], odds: { playoffs: .5, division: 0, oneSeed: 0 }, ...extra })
const picture = (us = {}, extra = {}) => ({ throughWeek: 14, nextWeek: 15, conferences: [{ name: 'AFC',
  seeds: [row(LEAD, { seed: 1, divisionRank: 1, wins: 12, losses: 3 }), row(LAST, { seed: 7, divisionRank: 2, wins: 8, losses: 7 })],
  hunt: [row(US, { rank: 8, divisionRank: 3, wins: 8, losses: 7, reasons: ['Won the head-to-head: Bengals ahead of Ravens.'], ...us }), row(OUT, { rank: 9, divisionRank: 4, wins: 6, losses: 9 })],
}], ...extra })
const odds = (playoffs, division = 0, oneSeed = 0) => ({ playoffs, division, oneSeed })
const base = (extra = {}) => ({
  season: 2, rules: 'madden', team: US, wins: 8, losses: 7, ties: 0, remainingGames: 2, simulations: 20000,
  current: odds(.4), markers: { playoffs: null, division: 'eliminated', oneSeed: 'eliminated' },
  winOut: { ...odds(.8), controlsDestiny: false }, ceiling: { bestSeed: 5, seedOdds: [0, 0, 0, 0, .1, .1, .2] },
  winsNeeded: [{ finalWins: 8, record: '8-9', chance: .25, ...odds(.001) }, { finalWins: 9, record: '9-8', chance: .45, ...odds(.3) }, { finalWins: 10, record: '10-7', chance: .3, ...odds(.8) }],
  winOutRisks: [{ ...game(30, 16, OTHER, LEAD), rootFor: 'home', swing: .37 }, { ...game(20, 15, FOE, OUT), rootFor: 'away', swing: -.21 }],
  rootGoal: 'playoffs', rootThisWeek: [{ ...game(20, 15, FOE, OUT), rootFor: 'away', swing: -.12 }], scenarios: null,
  nextWeek: 15, nextGame: { ...game(10, 15, FOE, US), winProb: .6, ifWin: odds(.55), ifLoss: odds(.15) }, seeds: ['out', 'out', 'out', 'out', null, null, null], ...extra,
})
const schedule = [game(10, 15, FOE, US), game(11, 16, US, LAST), game(20, 15, FOE, OUT), game(30, 16, OTHER, LEAD)]
const goal = (status, clinchedBy = [], eliminatedBy = []) => ({ status, clinchedBy, eliminatedBy })
const entry = (...conditions) => ({ text: 'raw', conditions: conditions.map(([gameId, t]) => ({ gameId, winner: t.abbrName })) })
const finalWeek = (playoffs, extra = {}) => base({ remainingGames: 1, nextWeek: 17, winsNeeded: base().winsNeeded.slice(0, 2), wins: 8, losses: 8, winOut: { ...odds(.7), controlsDestiny: false },
  nextGame: { ...game(10, 17, FOE, US), winProb: .6, ifWin: odds(.7), ifLoss: odds(0) }, scenarios: { goals: { playoffs, division: goal('out'), oneSeed: goal('out') } }, ...extra })
const finalGames = [game(10, 17, FOE, US), game(20, 17, LAST, OUT), game(30, 17, OTHER, LEAD)]

async function show(data, { games = schedule, standings = picture(), snapshots = [] } = {}) {
  client.getPlayoffPath.mockImplementation(async abbr => abbr === data.team.abbrName ? data : null)
  client.getPlayoffPicture.mockResolvedValue(standings)
  client.getPlayoffRemaining.mockResolvedValue({ nextWeek: data.nextWeek, games })
  client.getPlayoffOddsHistory.mockResolvedValue({ snapshots })
  const view = render(<MemoryRouter initialEntries={[`/playoffs/${data.team.abbrName}?season=2`]}><Routes><Route path="/playoffs/:abbr" element={<PlayoffPathPage />} /></Routes></MemoryRouter>)
  return { ...view, story: await screen.findByRole('region', { name: 'Where they stand' }) }
}
const cells = name => within(screen.getByRole('table', { name })).getAllByRole('row').map(r => [...r.cells].map(c => c.textContent.trim()))
const snapshot = (week, playoffs) => ({ week, teams: [{ team: US, ...odds(playoffs) }] })
beforeEach(() => {
  vi.resetAllMocks()
  clearLoadCache()
  captured.length = 0
})

it('opens with where the team stands, why it trails, and who it still plays', async () => {
  const { story } = await show(base(), { snapshots: [snapshot(14, .2)] })
  expect(story).toHaveTextContent('level with the Bengals for the last spot but behind on their head-to-head result')
  expect(story).toHaveTextContent('Their playoff chance is 40%, up from 20% a week ago.')
  expect(story).toHaveTextContent('If they win both games left, their chance of getting in is 80%. Winning just one makes it 30%.')
  expect(story).toHaveTextContent('They still play the Bengals in Week 17.')
  expect(screen.getAllByRole('heading', { level: 2 }).slice(1).map(h => h.textContent)).toEqual(['This week: at the Jets', 'Who to root for this week', 'Who helps if they win out', 'What each finish gets them', 'Where the Ravens could finish'])
})
it('lists every helpful result for a team that wins out, with its week', async () => {
  await show(base())
  expect(cells('Who helps if they win out').slice(1)).toEqual([['W17', 'BRO @ BIL', 'Bills', '37 pts'], ['W16', 'STE @ JET', 'Steelers', '21 pts']])
})
it('compares with the start of the week once games in it are final', async () => {
  const { story } = await show(base(), { standings: picture({}, { throughWeek: 15 }), snapshots: [snapshot(14, .1), snapshot(15, .38)] })
  expect(story).toHaveTextContent('Their playoff chance is 40%.')
  expect(story).not.toHaveTextContent('a week ago')
})
it('keeps the rooting table in the final week, limited to games that still matter', async () => {
  const playoffs = goal('open', [entry([10, US], [20, OUT])], [entry([10, FOE]), entry([20, LAST])])
  const { story } = await show(finalWeek(playoffs, { rootThisWeek: [{ ...finalGames[1], rootFor: 'away', swing: -.5 }, { ...finalGames[2], rootFor: 'home', swing: .04 }] }), { games: finalGames })
  expect(story).toHaveTextContent('They need a win and a Bengals loss')
  expect(story).toHaveTextContent('This assumes none of the remaining games ends in a tie.')
  expect(screen.getByRole('region', { name: 'What has to happen' })).toHaveTextContent('They need to beat the Jets and get a Steelers win over the Bengals.')
  expect(cells('Who to root for this week').slice(1)).toEqual([['STE @ BEN', 'Steelers', '50 pts']])
  expect(cells('This week: at the Jets')).toEqual([['Result', 'Playoffs'], ['Win', '70%'], ['Lose', '0%']])
  expect(new URL(screen.getByRole('link', { name: /What-If/ }).href).searchParams.get('picks')).toBe('10a,20a')
})
it('does not call a win enough when only simulations say so', async () => {
  const { story } = await show(finalWeek(goal('open', [entry([10, US], [20, OUT]), entry([10, US], [30, OTHER])]), { winOut: { ...odds(.96), controlsDestiny: false } }), { games: finalGames })
  expect(within(story).getByRole('heading')).toHaveTextContent('A win would almost certainly get them in')
})
it('tells an eliminated team what a win would do to a rival', async () => {
  const data = finalWeek(goal('out'), { markers: { playoffs: 'eliminated', division: 'eliminated', oneSeed: 'eliminated' } })
  const rival = { team: FOE, scenarios: { goals: { playoffs: goal('open', [entry([10, FOE])], [entry([10, US])]), division: goal('out'), oneSeed: goal('out') } } }
  client.getPlayoffLeverage.mockResolvedValue({ games: [{ gameId: 10, teams: [{ team: US }, { team: FOE, current: odds(.6), ifWin: odds(1), ifLoss: odds(0) }] }] })
  const show2 = show(data, { games: finalGames })
  client.getPlayoffPath.mockImplementation(async abbr => abbr === FOE.abbrName ? rival : data)
  const { story } = await show2
  expect(story).toHaveTextContent('beating the Jets this week would knock them out of the playoffs.')
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
  expect(screen.queryByRole('link', { name: /What-If/ })).not.toBeInTheDocument()
})
it.each([[true, 'against the Bengals, the No. 2 seed'], [false, 'against the No. 2 seed, currently the Bengals']])('names a first-round opponent outright only when its seed is locked: %s', async (locked, text) => {
  const marks = (rank, open = []) => Array.from({ length: 7 }, (_, i) => i === rank - 1 || open.includes(i + 1) ? null : i < rank ? 'out' : 'safe')
  const standings = picture()
  standings.conferences[0].seeds = [standings.conferences[0].seeds[0], { ...standings.conferences[0].seeds[1], seed: 2, divisionRank: 1 }, row(US, { seed: 7, divisionRank: 3, wins: 10, losses: 7 })]
  standings.conferences[0].hunt = []
  client.getPlayoffClinch.mockResolvedValue({ teams: [{ team: LAST, playoffs: 'clinched', seeds: marks(2, locked ? [] : [3]) }] })
  const { story } = await show(base({ wins: 10, losses: 7, remainingGames: 0, nextGame: null, winsNeeded: [], winOutRisks: [], rootThisWeek: [], current: odds(1), markers: { playoffs: 'clinched', division: 'eliminated', oneSeed: 'eliminated' }, seeds: marks(7), ceiling: { bestSeed: 7, seedOdds: [0, 0, 0, 0, 0, 0, 1] } }), { standings })
  await waitFor(() => expect(story).toHaveTextContent(`They open the playoffs on the road ${text}.`))
  expect(story).toHaveTextContent("They finished 10-7 and have the AFC's No. 7 seed locked up.")
})
it('shows the final seed and the bracket once the season is over', async () => {
  const { story } = await show(base({ simulations: 0, remainingGames: 0, nextWeek: null, nextGame: null, markers: { playoffs: 'clinched', division: 'eliminated', oneSeed: 'eliminated' }, ceiling: { bestSeed: 7, seedOdds: [0, 0, 0, 0, 0, 0, 1] } }))
  expect(story).toHaveTextContent('They finished 8-7 and got the No. 7 seed.')
  expect(screen.getByRole('link', { name: 'See the playoff bracket →' })).toHaveAttribute('href', '/playoffs?season=2')
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
})
it('folds rare and decided records without losing any of their chance', async () => {
  const wins = (finalWins, chance, playoffs) => ({ finalWins, record: `${finalWins}-${17 - finalWins}`, chance, ...odds(playoffs) })
  await show(base({ wins: 4, losses: 4, remainingGames: 9, winOut: { ...odds(1), controlsDestiny: true }, winsNeeded: [wins(4, .003, 0), wins(5, .057, 0), wins(6, .2, .001), wins(8, .4, .5), wins(9, .3, .9), wins(10, .002, 1), wins(11, .038, 1), wins(13, 0, 1)] }))
  expect(cells('What each finish gets them').slice(1)).toEqual([
    ['10-7 or better', '6-3 or better', '4%', '>99%'], ['9-8', '5-4', '30%', '90%'], ['8-9', '4-5', '40%', '50%'], ['6-11 or worse', '2-7 or worse', '26%', '<1%'],
  ])
})
it('still works with a response that has none of the newer fields', async () => {
  const data = base()
  for (const field of ['rootGoal', 'nextWeek', 'nextGame', 'seeds']) delete data[field]
  const { story } = await show(data)
  expect(story).toHaveTextContent('Their playoff chance is 40%.')
  expect(cells('Who to root for this week')).toHaveLength(2)
})
it('shows only the result for a team the server has eliminated', async () => {
  const { story } = await show(settledFixture, { games: [] })
  expect(story).toHaveTextContent('At 7-9, they can no longer make the playoffs.')
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
})
it('exports the story, the final-week results and every table as shown', async () => {
  const playoffs = goal('open', [entry([10, US], [20, OUT]), entry([10, US], [30, OTHER]), entry([20, OUT], [30, OTHER])], [entry([10, FOE], [20, LAST])])
  for (const [data, games] of [[base(), schedule], [finalWeek(playoffs, { rootThisWeek: [{ ...finalGames[1], rootFor: 'away', swing: -.5 }] }), finalGames]]) {
    captured.length = 0
    clearLoadCache()
    const { container, unmount, story } = await show(data, { games })
    for (const spec of new Map(captured.map(s => [s.name, s])).values()) {
      const title = spec.name.split(' — ')[1]
      const section = container.querySelector(`section[aria-label="${title}"]`)
      if (title === 'Where they stand') {
        await expectExportParity({ surface: 'path-story', container, scope: rowsScope([...story.querySelectorAll('dl > div')]), spec })
        for (const node of story.querySelectorAll('h2, [data-line]')) expect(spec.notes).toContain(node.textContent.trim())
      } else if (title === 'What has to happen') {
        await expectExportParity({ surface: 'path-scenarios', container, scope: rowsScope([...section.querySelectorAll('li, p:only-child')]), spec })
        for (const node of section.querySelectorAll('h3, .space-y-4 p')) expect(spec.rows.flatMap(r => [r.goal, r.text])).toContain(node.textContent)
        expect(spec.notes).toContain('This assumes none of the remaining games ends in a tie.')
      } else {
        await expectExportParity({ surface: 'team-data-table', container, scope: section, spec })
        for (const note of section.querySelectorAll('section > p')) expect(spec.notes).toContain(note.textContent)
      }
    }
    unmount()
  }
})
