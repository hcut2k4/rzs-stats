import { verdict, winOutAnswer, winsTarget } from '../utils/pathCopy'

const team = { displayName: 'Bears', abbrName: 'CHI' }
const base = { team, wins: 4, losses: 2, ties: 0, remainingGames: 11, simulations: 20000, current: { playoffs: 0.88 }, markers: {}, winOut: { playoffs: 1, controlsDestiny: false }, ceiling: { bestSeed: 1 } }
const row = (finalWins, playoffs) => ({ finalWins, record: `${finalWins}-${17 - finalWins}`, playoffs })

it.each([
  [0.95, 'The Bears are in great shape'], [0.7, 'The Bears are in good shape'], [0.5, 'The Bears are on the bubble'],
  [0.2, 'The Bears have work to do'], [0.05, 'The Bears are a long shot'], [0, 'The Bears are a major long shot'],
])('sums up a %d playoff chance', (playoffs, title) => expect(verdict({ ...base, current: { playoffs } }).title).toBe(title))

it('spells out the record, games left and chance', () => {
  expect(verdict({ ...base, wins: 1, losses: 5, current: { playoffs: 0.004 } }).text).toBe('They are 1-5 with 11 games left. When we simulate the rest of the season 20,000 times, they make the playoffs less than 1% of the time.')
  expect(verdict({ ...base, remainingGames: 1 }).text).toContain('with 1 game left')
})

it('reports finished seasons as settled', () => {
  expect(verdict({ ...base, simulations: 0, remainingGames: 0, markers: { playoffs: 'clinched' }, ceiling: { bestSeed: 5 } }).text).toBe('They finished as the No. 5 seed.')
  expect(verdict({ ...base, simulations: 0, remainingGames: 0, markers: { playoffs: 'eliminated' }, ceiling: { bestSeed: null } }).text).toBe('They missed the playoffs.')
})

it('names the first win total that is nearly always enough and what one fewer costs', () => {
  expect(winsTarget({ ...base, winsNeeded: [row(9, 0.19), row(10, 0.78), row(11, 0.99), row(12, 1)] }))
    .toBe('Aim for 11 wins. Finishing 11-6 (7-4 the rest of the way) gets them in 99% of the time. At 10-7, it is 78%.')
})

it('covers teams with no safe total, no realistic total, and no unsafe total', () => {
  expect(winsTarget({ ...base, wins: 3, winsNeeded: [row(9, 0.34), row(10, 0.79)] })).toBe('Aim for at least 10 wins. Finishing 10-7 (7-4 the rest of the way) gets them in 79% of the time.')
  expect(winsTarget({ ...base, wins: 1, winsNeeded: [row(8, 0.01), row(9, 0.11)] })).toBe('More than they are likely to get. Even 9-8 (8-3 the rest of the way), about the best finish that is realistic for them, gets them in only 11% of the time.')
  expect(winsTarget({ ...base, winsNeeded: [row(10, 0.95), row(11, 1)] })).toBe('Almost any realistic finish works. Even 10-7 (6-5 the rest of the way) gets them in 95% of the time.')
  expect(winsTarget({ ...base, wins: 1, winsNeeded: [row(8, 0.001)] })).toMatch(/gets them in less than 1% of the time\.$/)
  expect(winsTarget({ ...base, winsNeeded: [] })).toBeNull()
})

it('grades winning out from guaranteed to not enough', () => {
  const answer = (playoffs, controlsDestiny = false, remainingGames = 2) => winOutAnswer({ ...base, remainingGames, winOut: { playoffs, controlsDestiny } })
  expect(answer(1, true, 1)).toBe('They control their own destiny. If they win their last game, they are in, no matter what anyone else does.')
  expect(answer(1)).toMatch(/^They would almost certainly be in/)
  expect(answer(0.7)).toMatch(/^They would probably be in, but could still need help/)
  expect(answer(0.3)).toMatch(/^Even that might not be enough/)
})

it('compares against the rounded chance shown in the table and ignores noise in rare high totals', () => {
  expect(winsTarget({ ...base, wins: 3, winsNeeded: [row(9, 0.48), row(10, 0.8952), row(11, 0.88)] })).toMatch(/^Aim for 10 wins\. .* 90% of the time\. At 9-8, it is 48%\.$/)
})

it('is clear when a team has to win out or has one game left', () => {
  const late = { ...base, wins: 8, losses: 7, remainingGames: 2 }
  expect(winsTarget({ ...late, winsNeeded: [row(9, 0.1), row(10, 0.7)] })).toBe('They probably need to win out. Finishing 10-7 (2-0 the rest of the way) gets them in 70% of the time.')
  expect(winsTarget({ ...late, winsNeeded: [row(9, 0), row(10, 0.2)] })).toMatch(/^Even winning out might not be enough\./)
  expect(winsTarget({ ...late, remainingGames: 1, winsNeeded: [row(8, 0.12), row(9, 0.98)] })).toBe('If they win their last game, they get in 98% of the time. If they lose it, they get in 12% of the time.')
})
