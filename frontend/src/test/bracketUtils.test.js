import { describe, expect, it } from 'vitest'
import { buildBracket, buildBrackets, seedChanges } from '../components/playoffs/bracketUtils'
import picture from './fixtures/playoffs/picture.json'
import postseason from './fixtures/playoffs/partial-postseason.json'

const game = (round, conference, home, away, homeWins = true) => ({ round, conference, home: home.team, away: away.team, final: true, homeScore: homeWins ? 24 : 17, awayScore: homeWins ? 17 : 24 })
const pair = m => [m.home.seed, m.away.seed]
for (const conference of picture.conferences) describe(conference.name, () => {
  const seeds = conference.seeds
  it('pairs Wild Card seeds and gives seed one a bye', () => {
    const bracket = buildBracket(seeds, [], conference.name)
    expect(bracket.rounds[0].map(pair)).toEqual([[2, 7], [3, 6], [4, 5]])
    expect(bracket.bye.seed).toBe(1)
    expect(bracket.rounds[1][0].home.seed).toBe(1)
  })
  it.each(Array.from({ length: 8 }, (_, i) => i))('reseeds every Wild Card result combination %i', mask => {
    const games = [2, 3, 4].map((n, i) => game('WILD_CARD', conference.name, seeds.find(r => r.seed === n), seeds.find(r => r.seed === 9 - n), Boolean(mask & (1 << i))))
    const winners = [2, 3, 4].map((n, i) => mask & (1 << i) ? n : 9 - n).sort((a, b) => a - b)
    expect(buildBracket(seeds, games, conference.name).rounds[1].map(pair)).toEqual([[1, winners[2]], [winners[0], winners[1]]])
  })
  it('sets seed one versus seven immediately after the seven wins', () => {
    const games = [game('WILD_CARD', conference.name, seeds.find(r => r.seed === 2), seeds.find(r => r.seed === 7), false)]
    expect(pair(buildBracket(seeds, games, conference.name).rounds[1][0])).toEqual([1, 7])
  })
  it.each([[null, 17], [24, null], [null, null]])('does not advance a final row with missing scores %s–%s', (homeScore, awayScore) => {
    const unfinished = { ...game('WILD_CARD', conference.name, seeds[1], seeds[6]), homeScore, awayScore }
    const result = buildBracket(seeds, [unfinished], conference.name)
    expect(result.rounds[1][0].away.type).toBe('placeholder')
    expect(result.rounds[1][1].home.type).toBe('placeholder')
  })
  it('places seed seven away while the other Divisional winner is pending', () => {
    const games = [game('DIVISIONAL', conference.name, seeds[0], seeds[6], false), { ...game('DIVISIONAL', conference.name, seeds[2], seeds[3]), final: false }]
    const final = buildBracket(seeds, games, conference.name).rounds[2][0]
    expect(final.away.seed).toBe(7)
    expect(final.home.matchup.home.seed).toBe(3)
    expect(final.home.matchup.away.seed).toBe(4)
  })
  it('uses a scheduled Divisional participant to settle the other pairing', () => {
    const games = [game('WILD_CARD', conference.name, seeds[2], seeds[5]), game('WILD_CARD', conference.name, seeds[3], seeds[4]), { ...game('DIVISIONAL', conference.name, seeds[0], seeds[6]), final: false, homeScore: null, awayScore: null }]
    expect(buildBracket(seeds, games, conference.name).rounds[1].map(pair)).toEqual([[1, 7], [3, 4]])
  })
  it('uses scheduled Conference participants to constrain Wild Card advancement', () => {
    const games = [game('WILD_CARD', conference.name, seeds[2], seeds[5]), game('WILD_CARD', conference.name, seeds[3], seeds[4]), { ...game('CONFERENCE', conference.name, seeds[2], seeds[6]), final: false, homeScore: null, awayScore: null }]
    expect(buildBracket(seeds, games, conference.name).rounds[1].map(pair)).toEqual([[1, 7], [3, 4]])
  })
  it('uses actual pairings and final scores over projected ones', () => {
    const games = [game('WILD_CARD', conference.name, seeds[1], seeds[5]), game('DIVISIONAL', conference.name, seeds[0], seeds[4])]
    const result = buildBracket(seeds, games, conference.name)
    expect(pair(result.rounds[0][0])).toEqual([2, 6])
    expect(pair(result.rounds[1][0])).toEqual([1, 5])
    expect(result.rounds[1][0].homeScore).toBe(24)
  })
})
it('marks moves, field changes and both bye changes', () => {
  const baseline = picture.conferences[0].seeds
  const scenario = [baseline[1], baseline[0], ...baseline.slice(2, 6), { ...baseline[6], team: { teamId: -1 } }].map((r, i) => ({ ...r, seed: i + 1 }))
  const changes = seedChanges(baseline, scenario)
  expect(changes[baseline[1].team.teamId]).toEqual(['↑ from #2', '+BYE'])
  expect(changes[baseline[0].team.teamId]).toEqual(['↓ from #1', '−BYE'])
  expect(changes[baseline[6].team.teamId]).toEqual(['OUT'])
  expect(changes[-1]).toEqual(['NEW'])
})
it('shows no changes when no picks alter the picture', () => {
  expect(seedChanges(picture.conferences[0].seeds, structuredClone(picture.conferences[0].seeds))).toEqual({})
})

it('uses actual Wild Card games once even when both projected pairings differ', () => {
  const seeds = picture.conferences[0].seeds
  const result = buildBracket(seeds, [game('WILD_CARD', 'AFC', seeds[2], seeds[6])], 'AFC')
  expect(result.rounds[0].map(pair)).toEqual([[2, 6], [3, 7], [4, 5]])
  const ids = result.rounds[0].flatMap(m => [m.home.team.teamId, m.away.team.teamId])
  expect(new Set(ids).size).toBe(6)
})
it('retains both conferences seed metadata in the actual Super Bowl', () => {
  const conferences = structuredClone(picture.conferences)
  conferences[1].seeds[2].seedSource = 'confirmed'
  const final = game('SUPER_BOWL', null, conferences[0].seeds[0], conferences[1].seeds[2])
  const result = buildBrackets(conferences, [final])
  expect(result[0].superBowl.away).toMatchObject({ seed: 3, seedSource: 'confirmed', wins: conferences[1].seeds[2].wins })
  expect(result[0].superBowl).toEqual(result[1].superBowl)
})

it('accepts the backend partial-round contract with an unsynced Wild Card game', () => {
  const result = buildBracket(postseason.pictureSeeds, postseason.playoffGames, postseason.conference)
  expect(result.rounds[0].map(pair)).toEqual([[2, 7], [3, 6], [4, 5]])
  expect(result.rounds[1].map(pair)).toEqual([[1, 4], [2, 3]])
  expect(result.rounds[2][0].final).toBe(false)
})

it('shows no seed changes for the backend zero-pick postseason response', () => {
  expect(postseason.pictureSeeds.map(r => r.seedSource)).toContain('confirmed')
  expect(seedChanges(postseason.pictureSeeds, postseason.scenarioSeeds)).toEqual({})
  expect(seedChanges(postseason.pictureSeeds, postseason.exactSeeds)).toEqual({})
})
