import { onlyWay, ownResult, scenarioBlocks, winningResults } from '../utils/pathScenarios'
import { pathScenario } from '../utils/playoffScenario'

const T = Object.fromEntries(['Vikings', 'Dolphins', 'Texans', 'Lions', 'Bills', 'Colts', 'Jets'].map((name, i) => [name, { teamId: i + 1, abbrName: name.slice(0, 3).toUpperCase(), displayName: name }]))
const game = (gameId, home, away) => ({ gameId, week: 17, home: T[home], away: T[away], homeWinProb: .5 })
const games = [game(1, 'Dolphins', 'Vikings'), game(2, 'Texans', 'Lions'), game(3, 'Bills', 'Colts')]
const win = (gameId, name) => ({ gameId, winner: T[name].abbrName })
const entry = (...conditions) => ({ text: 'raw', conditions })
const open = (clinchedBy, eliminatedBy = []) => ({ status: 'open', clinchedBy, eliminatedBy })
const settled = { status: 'out', clinchedBy: [], eliminatedBy: [] }
const data = (goals, extra = {}) => ({ season: 2, team: T.Vikings, wins: 8, remainingGames: 1, winOutRisks: [], rootThisWeek: [], scenarios: { goals: { playoffs: settled, division: settled, oneSeed: settled, ...goals } }, ...extra })
const lines = (goal, extra, list = games) => scenarioBlocks(['playoffs'], data({ playoffs: goal }, extra), list)[0].lines

it('says one win settles it both ways only when both are proven', () => {
  expect(lines(open([entry(win(1, 'Vikings'))], [entry(win(1, 'Dolphins'))]))).toEqual([{ text: "Beat the Dolphins and they're in. Lose and they're out." }])
  expect(lines(open([entry(win(1, 'Vikings')), entry(win(2, 'Texans'))], [entry(win(1, 'Dolphins'), win(2, 'Lions'))])).map(l => l.text)).toEqual([
    "Beat the Dolphins and they're in.", 'If they lose, they still get in with a Texans win over the Lions.',
  ])
})
it('puts two required results in one sentence and more in a list', () => {
  expect(lines(open([entry(win(1, 'Vikings'), win(2, 'Texans'))], [entry(win(1, 'Dolphins')), entry(win(2, 'Lions'))]))).toEqual([{ text: 'They need to beat the Dolphins and get a Texans win over the Lions.' }])
  const three = lines(open([entry(win(1, 'Vikings'), win(2, 'Texans'), win(3, 'Bills'))], [entry(win(1, 'Dolphins')), entry(win(2, 'Lions')), entry(win(3, 'Colts'))]))
  expect(three[0]).toEqual({ text: 'They need all three of these:', items: ['The Vikings beat the Dolphins', 'The Texans beat the Lions', 'The Bills beat the Colts'] })
})
it('does not call a listed route the only one without proof', () => {
  const goal = open([entry(win(1, 'Vikings'), win(2, 'Texans'))], [entry(win(1, 'Dolphins'))])
  expect(onlyWay(goal)).toBeNull()
  expect(lines(goal).map(l => l.text)).toEqual(['A win over the Dolphins is enough with a Texans win over the Lions.', "Lose and they're out."])
})
it('pulls a shared requirement out of the choices', () => {
  expect(lines(open([entry(win(2, 'Texans'), win(3, 'Bills')), entry(win(2, 'Texans'), win(1, 'Dolphins'))]), { team: T.Jets, remainingGames: 0 })).toEqual([
    { text: "They're in with a Texans win over the Lions, plus either of these:", items: ['The Bills beat the Colts', 'The Dolphins beat the Vikings'] },
  ])
})
it('keeps the team in every condition when listing what knocks it out', () => {
  const [first, second] = lines(open([], [entry(win(1, 'Vikings'), win(2, 'Lions'))]))
  expect(first.text).toBe("They're out with a Vikings win over the Dolphins and a Lions win over the Texans.")
  expect(second.text).toMatch(/too many combinations/)
})
it('joins the division and No. 1 seed only when the same results decide both', () => {
  const same = open([entry(win(1, 'Vikings'))], [entry(win(1, 'Dolphins'))])
  const headings = goals => scenarioBlocks(['division', 'oneSeed'], data(goals), games).map(b => b.heading)
  expect(headings({ division: same, oneSeed: same })).toEqual(['To win the division and get the No. 1 seed'])
  expect(headings({ division: same, oneSeed: open([entry(win(1, 'Vikings'), win(2, 'Texans'))]) })).toEqual(['To win the division', 'To get the No. 1 seed'])
})
it('falls back to the server text when a game is unknown', () => {
  expect(lines(open([{ text: 'Bills win over the Jets' }], []), {}, undefined)).toEqual([{ text: "Any one of these is enough, and they're in:", items: ['Bills win over the Jets'] }])
})
it('finds its own last game from the next game when the schedule did not load', () => {
  const goal = open([entry(win(1, 'Vikings'))], [entry(win(1, 'Dolphins'))])
  expect(lines(goal, { nextGame: games[0] }, undefined)[0].text).toBe("Beat the Dolphins and they're in. Lose and they're out.")
  expect(ownResult(goal, T.Vikings, games[0])).toEqual({ winIsEnough: true, lossIsFatal: true })
})
it.each([[5, false], [6, true]])('warns that a list may be cut off only when it is full: %i entries', (length, warned) => {
  const found = lines(open(Array.from({ length }, (_, i) => ({ text: `Result ${i}` }))))
  expect(found.some(l => /simplest combinations/.test(l.text))).toBe(warned)
})
it('links What-If to one real way in, led by the team winning', () => {
  const goal = open([entry(win(2, 'Texans'), win(3, 'Bills')), entry(win(1, 'Vikings'), win(3, 'Colts'))])
  const results = winningResults(goal, T.Vikings)
  expect(results).toEqual([win(1, 'Vikings'), win(3, 'Colts')])
  const url = new URL(pathScenario(data({ playoffs: goal }, { winOutRisks: [{ gameId: 2, rootFor: 'home' }] }), games, results), 'https://example.com')
  expect(url.searchParams.get('picks')).toBe('1a,3a')
})
