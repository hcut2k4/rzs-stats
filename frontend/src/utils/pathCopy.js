import { formatOdds } from './playoffOdds'
import { recordText } from './teamProfile'

const words = p => formatOdds(p).replace('<', 'less than ').replace('>', 'more than ')
const winAll = n => n === 1 ? 'win their last game' : `win all ${n} games they have left`

const SHAPE = [
  [0.9, 'are in great shape'],
  [0.65, 'are in good shape'],
  [0.35, 'are on the bubble'],
  [0.1, 'have work to do'],
  [0.02, 'are a long shot'],
  [0, 'are a major long shot'],
]

export function verdict(data) {
  const { team, markers, current, remainingGames, simulations, ceiling } = data
  const name = `The ${team.displayName}`
  const settled = simulations === 0
  if (markers?.playoffs === 'eliminated') return { title: `${name} are out`, text: settled ? 'They missed the playoffs.' : 'They can no longer make the playoffs, no matter what happens from here.' }
  if (settled && ceiling.bestSeed != null) return { title: `${name} are in`, text: `They finished as the No. ${ceiling.bestSeed} seed.` }
  if (markers?.oneSeed === 'clinched') return { title: `${name} have the No. 1 seed`, text: 'They have clinched it, along with a first-round bye. Nothing left this season can change that.' }
  if (markers?.playoffs === 'clinched') return { title: `${name} are in`, text: 'They have clinched a playoff spot. All that is left to settle is their seed.' }
  if (remainingGames === 0) return { title: `${name} are waiting on other results`, text: `They have played all their games and finished ${recordText(data)}. When we simulate the games left around the league, they make the playoffs ${words(current.playoffs)} of the time.` }
  return {
    title: `${name} ${SHAPE.find(([min]) => current.playoffs >= min)[1]}`,
    text: `They are ${recordText(data)} with ${remainingGames} ${remainingGames === 1 ? 'game' : 'games'} left. When we simulate the rest of the season ${simulations.toLocaleString('en-US')} times, they make the playoffs ${words(current.playoffs)} of the time.`,
  }
}

export function winsTarget({ winsNeeded: rows, wins, remainingGames }) {
  if (!rows.length) return null
  const finish = row => `${row.record} (${row.finalWins - wins}-${remainingGames - (row.finalWins - wins)} the rest of the way)`
  if (remainingGames === 1) {
    const win = rows.find(r => r.finalWins === wins + 1)
    const loss = rows.find(r => r.finalWins === wins)
    return [win && `If they win their last game, they get in ${words(win.playoffs)} of the time.`, loss && `If they lose it, they get in ${words(loss.playoffs)} of the time.`].filter(Boolean).join(' ')
  }
  const safe = rows.findIndex(r => Math.round(r.playoffs * 100) >= 90)
  const best = rows.at(-1)
  const mustWinOut = best.finalWins === wins + remainingGames
  if (safe === 0) return `Almost any realistic finish works. Even ${finish(rows[0])} gets them in ${words(rows[0].playoffs)} of the time.`
  if (safe > 0) return `Aim for ${rows[safe].finalWins} wins. Finishing ${finish(rows[safe])} gets them in ${words(rows[safe].playoffs)} of the time. At ${rows[safe - 1].record}, it is ${words(rows[safe - 1].playoffs)}.`
  if (mustWinOut) return `${best.playoffs >= 0.5 ? 'They probably need to win out.' : 'Even winning out might not be enough.'} Finishing ${finish(best)} gets them in ${words(best.playoffs)} of the time.`
  if (best.playoffs >= 0.5) return `Aim for at least ${best.finalWins} wins. Finishing ${finish(best)} gets them in ${words(best.playoffs)} of the time.`
  return `More than they are likely to get. Even ${finish(best)}, about the best finish that is realistic for them, gets them in ${best.playoffs < 0.005 ? '' : 'only '}${words(best.playoffs)} of the time.`
}

export function winOutAnswer({ markers, winOut, remainingGames }) {
  if (markers?.playoffs === 'clinched') return 'Their playoff spot is safe either way. Winning out can still help their seed.'
  if (winOut.controlsDestiny) return `They control their own destiny. If they ${winAll(remainingGames)}, they are in, no matter what anyone else does.`
  if (winOut.playoffs >= 0.995) return `They would almost certainly be in. If they ${winAll(remainingGames)}, they make it ${words(winOut.playoffs)} of the time, but it is not mathematically guaranteed yet.`
  if (winOut.playoffs >= 0.5) return `They would probably be in, but could still need help. If they ${winAll(remainingGames)}, they make it ${words(winOut.playoffs)} of the time.`
  return `Even that might not be enough. If they ${winAll(remainingGames)}, they make it ${words(winOut.playoffs)} of the time, so they would need help from other teams.`
}
