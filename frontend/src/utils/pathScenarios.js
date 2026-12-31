const LIST_CAP = 6
const TEXT = {
  playoffs: { heading: 'To make the playoffs', reward: "they're in", still: 'they still get in', lost: "they're out" },
  division: { heading: 'To win the division', reward: 'the division is theirs', still: 'they still win the division', lost: 'the division is gone' },
  oneSeed: { heading: 'To get the No. 1 seed', reward: 'they get the No. 1 seed and a first-round bye', still: 'they still get the No. 1 seed', lost: 'the No. 1 seed is gone' },
  both: { heading: 'To win the division and get the No. 1 seed', reward: 'they win the division and get the No. 1 seed and a first-round bye', still: 'they still get both', lost: 'both are gone' },
}
const key = c => `${c.gameId}:${c.winner}`
const cap = text => text[0].toUpperCase() + text.slice(1)
const WORDS = ['', 'one', 'both', 'all three', 'all four', 'all five', 'all six']
const every = n => WORDS[n] ?? `all ${n}`
const oneOf = n => n === 2 ? 'either' : 'at least one'
const joinAnd = parts => parts.length < 3 ? parts.join(' and ') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`

export const hasTeam = (game, team) => [game.home.teamId, game.away.teamId].includes(team.teamId)
export const opponentOf = (game, team) => game.home.teamId === team.teamId ? game.away : game.home
export function ownGameLeft(data, games) {
  return data.remainingGames === 1 ? games?.find(g => hasTeam(g, data.team)) ?? data.nextGame ?? null : null
}

// What the final-week proof says about the team's own game, on its own.
export function ownResult(goal, team, own) {
  if (!own || goal?.status !== 'open') return {}
  const alone = (entries, won) => entries.some(e => e.conditions?.length === 1 && e.conditions[0].gameId === own.gameId && (e.conditions[0].winner === team.abbrName) === won)
  return { winIsEnough: alone(goal.clinchedBy, true), lossIsFatal: alone(goal.eliminatedBy, false) }
}

// The only way to a goal: every condition is required, because the opposite of each one is proven to end it.
export function onlyWay(goal) {
  if (goal?.status !== 'open' || goal.clinchedBy.length !== 1) return null
  const needed = goal.clinchedBy[0].conditions ?? []
  const proven = needed.length > 0 && goal.eliminatedBy.length === needed.length && goal.eliminatedBy.every(e => e.conditions?.length === 1 && needed.some(c => c.gameId === e.conditions[0].gameId && c.winner !== e.conditions[0].winner))
  return proven ? needed : null
}

// One set of final-week results that gets the goal, with the team's own win in it when there is one.
export function winningResults(goal, team) {
  if (goal?.status !== 'open') return null
  const size = e => e.conditions.length - (e.conditions.some(c => c.winner === team.abbrName) ? 100 : 0)
  return goal.clinchedBy.filter(e => e.conditions?.length).sort((a, b) => size(a) - size(b))[0]?.conditions ?? null
}

function scenarioBlock(value, data, games) {
  const goal = data.scenarios?.goals?.[value === 'both' ? 'division' : value]
  if (goal?.status !== 'open') return null
  const { heading, reward, still, lost } = TEXT[value]
  const { team } = data
  const own = ownGameLeft(data, games)
  const byId = new Map([...(own ? [own] : []), ...(games ?? [])].map(g => [g.gameId, g]))
  const { clinchedBy, eliminatedBy } = goal
  const all = [...clinchedBy, ...eliminatedBy]
  const partial = entries => entries.length >= LIST_CAP ? [{ text: 'Only the simplest combinations are listed. There may be others.' }] : []
  if (!all.length) return { value, heading, lines: [{ text: 'Still open, but it takes too many combinations, or a tiebreaker on points, to list.' }] }
  if (all.some(e => !e.conditions?.length || e.conditions.some(c => !byId.has(c.gameId)))) {
    return { value, heading, lines: [
      ...(clinchedBy.length ? [{ text: `Any one of these is enough, and ${reward}:`, items: clinchedBy.map(e => e.text) }, ...partial(clinchedBy)] : []),
      ...(eliminatedBy.length ? [{ text: `Any one of these means ${lost}:`, items: eliminatedBy.map(e => e.text) }, ...partial(eliminatedBy)] : []),
    ] }
  }
  const sides = c => {
    const g = byId.get(c.gameId)
    return g.home.abbrName === c.winner ? [g.home.displayName, g.away.displayName] : [g.away.displayName, g.home.displayName]
  }
  const result = c => `the ${sides(c)[0]} beat the ${sides(c)[1]}`
  const aWin = c => `${/^[AEIOU]/.test(sides(c)[0]) ? 'an' : 'a'} ${sides(c)[0]} win over the ${sides(c)[1]}`
  const isOwn = c => own != null && c.gameId === own.gameId
  const ownWin = c => isOwn(c) && c.winner === team.abbrName
  const { winIsEnough, lossIsFatal } = ownResult(goal, team, own)
  const opponent = own && `the ${opponentOf(own, team).displayName}`

  // Shared requirements come first, then the choices, so nothing is repeated on every line.
  const options = (lists, lead) => {
    if (lists.length === 1) return lists[0].length < 3 ? [{ text: `${lead} with ${joinAnd(lists[0].map(aWin))}.` }] : [{ text: `${lead} if ${every(lists[0].length)} of these happen:`, items: lists[0].map(c => cap(result(c))) }]
    const common = lists[0].filter(c => lists.every(l => l.some(x => key(x) === key(c))))
    const rest = lists.map(l => l.filter(c => !common.some(x => key(x) === key(c))))
    const items = (common.length ? rest : lists).map(l => cap(joinAnd(l.map(result))))
    return [{ text: common.length ? `${lead} with ${joinAnd(common.map(aWin))}, plus ${oneOf(rest.length)} of these:` : `${lead} if ${oneOf(lists.length)} of these happens:`, items }]
  }
  const conditions = entries => entries.map(e => e.conditions)

  const lines = []
  const needed = onlyWay(goal)
  if (needed?.length === 1) {
    const [winner, loser] = sides(needed[0])
    lines.push({ text: ownWin(needed[0]) ? `Beat ${opponent} and ${reward}. Lose and ${lost}.` : `${cap(reward)} if the ${winner} beat the ${loser}. If the ${loser} win, ${lost}.` })
  } else if (needed?.length === 2) {
    const mine = needed.find(ownWin)
    lines.push({ text: mine ? `They need to beat ${opponent} and get ${aWin(needed.find(c => c !== mine))}.` : `They need ${joinAnd(needed.map(aWin))}.` })
  } else if (needed) {
    lines.push({ text: `They need ${every(needed.length)} of these:`, items: needed.map(c => cap(result(c))) }, { text: `If any one goes the other way, ${lost}.` })
  } else {
    const withWin = clinchedBy.filter(e => e.conditions.some(ownWin))
    const without = clinchedBy.filter(e => !e.conditions.some(ownWin))
    const fallback = without.filter(e => !e.conditions.some(isOwn))
    const needsLoss = without.filter(e => e.conditions.some(isOwn))
    if (winIsEnough) lines.push({ text: `Beat ${opponent} and ${reward}.` })
    else if (withWin.length) lines.push(...options(conditions(withWin).map(l => l.filter(c => !ownWin(c))), `A win over ${opponent} is enough`))
    if (fallback.length) lines.push(...options(conditions(fallback), !own ? cap(reward) : withWin.length ? `If they lose, ${still}` : `Win or lose, ${reward}`))
    if (needsLoss.length) lines.push(...options(conditions(needsLoss), cap(reward)))
    if (lossIsFatal) lines.push({ text: `Lose and ${lost}.` })
    else if (eliminatedBy.length && !clinchedBy.length) lines.push(...options(conditions(eliminatedBy), cap(lost)), ...partial(eliminatedBy))
    if (!clinchedBy.length) lines.push({ text: 'What clinches it takes too many combinations, or a tiebreaker on points, to list.' })
    lines.push(...partial(clinchedBy))
  }
  return { value, heading, lines }
}

export function scenarioBlocks(open, data, games) {
  const goals = data.scenarios?.goals
  if (!goals) return []
  const shape = goal => JSON.stringify([goal?.clinchedBy, goal?.eliminatedBy].map(entries => entries?.map(e => e.conditions?.map(key).sort()).sort()))
  const same = open.includes('division') && open.includes('oneSeed') && goals.division.clinchedBy.length > 0 && shape(goals.division) === shape(goals.oneSeed)
  const values = same ? [...open.filter(v => v === 'playoffs'), 'both'] : open
  return values.map(v => scenarioBlock(v, data, games)).filter(Boolean)
}
