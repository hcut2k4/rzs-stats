import { useState, useEffect, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import Tabs from '../components/Tabs'
import DeservedTab from '../components/DeservedTab'
import { getSeasons, getAvailableWeeks, getGames, getPlayoffPicture } from '../api/client'
import { TeamLogo } from '../components/TeamLogo'
import PageHeader from '../components/PageHeader'
import ExportMenu from '../components/ExportMenu'
import { weekLabel } from '../utils/playoffRounds'
import { isPlayoffView } from '../utils/playoffView'
import { seasonLabel, seasonNumber } from '../utils/seasons'

function TeamSide({ team, won, align }) {
  return (
    <div className={`flex items-center gap-2 ${align === 'right' ? 'justify-end' : ''} ${won ? 'font-bold' : 'text-muted'}`}>
      {align === 'right' && <span>{team?.abbrName}</span>}
      <TeamLogo abbr={team?.abbrName} size={28} />
      {align !== 'right' && <span>{team?.abbrName}</span>}
    </div>
  )
}

const gameScore = (game, key) => (game.status < 2 ? null : game[key] ?? null)

function GameRow({ game, i }) {
  const away = gameScore(game, 'awayScore')
  const home = gameScore(game, 'homeScore')
  const homeWon = home != null && away != null && home > away
  const awayWon = home != null && away != null && away > home
  const url = `https://neonsportz.com/leagues/RZS/games/${game.nsPk ?? game.gameId}`

  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className={`grid grid-cols-[1fr_auto_1fr] items-center gap-4 px-3 py-2 border-t border-line hover:bg-surface ${i % 2 ? 'bg-surface/60' : ''}`}
    >
      <TeamSide team={game.awayTeam} won={awayWon} />
      <div className="flex items-center gap-3 text-xl font-bold num">
        <span className={`w-8 text-right ${awayWon ? '' : 'text-muted'}`}>{away ?? '–'}</span>
        <span className="text-muted text-xs font-normal">@</span>
        <span className={`w-8 ${homeWon ? '' : 'text-muted'}`}>{home ?? '–'}</span>
      </div>
      <div className="flex items-center justify-end gap-3">
        {game.simmed && <span className="text-[10px] font-semibold tracking-wide border border-line rounded px-1 text-muted">SIM</span>}
        <TeamSide team={game.homeTeam} won={homeWon} align="right" />
      </div>
    </a>
  )
}

export default function GamesPage() {
  const [search, setSearch] = useSearchParams()
  const deserved = search.get('tab') === 'deserved'
  const setTab = tab => setSearch(prev => {
    const next = new URLSearchParams(prev)
    tab === 'games' ? next.delete('tab') : next.set('tab', tab)
    return next
  }, { replace: true })
  const [seasons, setSeasons] = useState([])
  const [season, setSeason] = useState(null)
  const [stage, setStage] = useState(null)
  const [weeks, setWeeks] = useState([])
  const [weekIndex, setWeekIndex] = useState(null)
  const [{ games, params }, setData] = useState({ games: [], params: null })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const requestRef = useRef(0)

  const selectSeason = next => {
    setSeason(next)
    setStage(null)
    setWeeks([])
    setWeekIndex(null)
    setData({ games: [], params: null })
    setLoading(true)
    setError(null)
  }

  const selectStage = next => {
    const req = ++requestRef.current
    setStage(next)
    setWeeks([])
    setWeekIndex(null)
    setData({ games: [], params: null })
    setLoading(true)
    setError(null)
    Promise.resolve()
      .then(() => getAvailableWeeks(season, next))
      .catch(() => [])
      .then(w => {
        if (req !== requestRef.current) return
        const list = w ?? []
        setWeeks(list)
        setWeekIndex(list.length ? list[list.length - 1] : null)
        if (!list.length) setLoading(false)
      })
  }

  useEffect(() => {
    getSeasons()
      .then(s => {
        setSeasons(s)
        if (s.length) selectSeason(s[s.length - 1])
      })
      .catch(() => setError("Couldn't load seasons. Try again in a moment."))
  }, [])

  useEffect(() => {
    if (season == null) return
    const req = ++requestRef.current
    Promise.resolve()
      .then(() => getPlayoffPicture(season, 'madden'))
      .catch(() => null)
      .then(picture => {
        if (req !== requestRef.current) return
        if (isPlayoffView(picture)) {
          return Promise.resolve()
            .then(() => getAvailableWeeks(season, 2))
            .catch(() => [])
            .then(playoffWeeks => {
              if (req !== requestRef.current) return
              if (playoffWeeks?.length) {
                setStage(2)
                setWeeks(playoffWeeks)
                setWeekIndex(playoffWeeks[playoffWeeks.length - 1])
                return
              }
              return Promise.resolve()
                .then(() => getAvailableWeeks(season, 1))
                .catch(() => [])
                .then(regWeeks => {
                  if (req !== requestRef.current) return
                  const list = regWeeks ?? []
                  setStage(1)
                  setWeeks(list)
                  setWeekIndex(list.length ? list[list.length - 1] : null)
                  if (!list.length) setLoading(false)
                })
            })
        }
        return Promise.resolve()
          .then(() => getAvailableWeeks(season, 1))
          .catch(() => [])
          .then(regWeeks => {
            if (req !== requestRef.current) return
            const list = regWeeks ?? []
            setStage(1)
            setWeeks(list)
            setWeekIndex(list.length ? list[list.length - 1] : null)
            if (!list.length) setLoading(false)
          })
      })
    return () => { requestRef.current += 1 }
  }, [season])

  useEffect(() => {
    if (season == null || stage == null || weekIndex == null) {
      setData(d => (d.params ? { games: [], params: null } : d))
      return
    }
    setLoading(true)
    setError(null)
    if (deserved) return
    let current = true
    getGames(season, stage, weekIndex)
      .then(games => { if (current) { setData({ games, params: { season, stage, week: weekIndex } }); setLoading(false) } })
      .catch(() => { if (current) { setError("Couldn't load games. Try again in a moment."); setLoading(false) } })
    return () => { current = false }
  }, [season, stage, weekIndex, deserved])

  const simBadges = g => g.simmed ? [{ kind: 'chip', text: 'SIM', tone: 'muted' }] : []
  const awayWon = g => g.status >= 2 && g.awayScore > g.homeScore
  const homeWon = g => g.status >= 2 && g.homeScore > g.awayScore
  const showChart = deserved && weekIndex != null
  const weekIdx = weeks.indexOf(weekIndex)
  const exportSpec = params && {
    name: 'Games',
    qualifier: `${seasonLabel(params.season)} · ${params.stage === 1 ? 'Regular season' : 'Playoffs'} · ${weekLabel(params.stage, params.week)} · ${games.length} games`,
    description: 'One row per game in the selected season, stage and week, in displayed order.',
    rows: games,
    cols: [
      { label: 'Away', desc: 'The visiting team name.', tone: g => awayWon(g) ? 'ink' : 'muted', weight: g => awayWon(g) ? 'bold' : 'normal', image: { text: g => g.awayTeam?.abbrName ?? '' }, logo: g => g.awayTeam?.abbrName, text: g => g.awayTeam?.displayName ?? '' },
      { label: 'Away Score', desc: 'Points scored by the visiting team; empty when unplayed.', tone: g => awayWon(g) ? 'ink' : 'muted', weight: () => 'bold', text: g => String(gameScore(g, 'awayScore') ?? ''), value: g => gameScore(g, 'awayScore'), z: '0' },
      { label: 'Home Score', desc: 'Points scored by the home team; empty when unplayed.', tone: g => homeWon(g) ? 'ink' : 'muted', weight: () => 'bold', text: g => String(gameScore(g, 'homeScore') ?? ''), value: g => gameScore(g, 'homeScore'), z: '0' },
      { label: 'Home', desc: 'The home team name.', badges: simBadges, tone: g => homeWon(g) ? 'ink' : 'muted', weight: g => homeWon(g) ? 'bold' : 'normal', image: { text: g => g.homeTeam?.abbrName ?? '' }, logo: g => g.homeTeam?.abbrName, text: g => g.homeTeam?.displayName ?? '' },
      { label: 'Winner', desc: 'The winning team name, Tie for a completed tie, or empty when unplayed.', text: g => g.status < 2 ? '' : g.awayScore === g.homeScore ? 'Tie' : (g.awayScore > g.homeScore ? g.awayTeam : g.homeTeam)?.displayName ?? '' },
      { label: 'Status', desc: 'Final means the game is completed; otherwise it is Unplayed.', text: g => g.status >= 2 ? 'Final' : 'Unplayed' },
      { label: 'Simmed', desc: 'Yes means the game was simulated.', text: g => g.simmed ? 'Yes' : 'No', imageHidden: true },
      { label: 'NeonSportz URL', imageHidden: true, desc: 'The link to the game on NeonSportz.', text: g => `https://neonsportz.com/leagues/RZS/games/${g.nsPk ?? g.gameId}` },
    ],
    api: {
      path: '/games', params,
      fields: {
        Away: 'awayTeam.displayName', Home: 'homeTeam.displayName',
        'Away Score': 'awayScore; null means unplayed.', 'Home Score': 'homeScore; null means unplayed.',
        Winner: 'For status >= 2, compare awayScore and homeScore; equal scores mean Tie. Otherwise empty.',
        Status: 'status >= 2 means completed (Final); otherwise Unplayed.',
        Simmed: 'simmed is mapped to Yes or No.',
        'NeonSportz URL': 'https://neonsportz.com/leagues/RZS/games/ followed by nsPk, falling back to gameId only when nsPk is null. gameId is the deduplication identity.',
      },
    },
  }

  return (
    <div>
      <PageHeader
        title="Games"
        qualifier={season != null && weekIndex != null
          ? `${seasonLabel(season)} · ${stage === 1 ? 'Regular season' : 'Playoffs'} · ${weekLabel(stage, weekIndex)}`
          : null}
      >
        <select className="field" value={season ?? ''} onChange={e => selectSeason(Number(e.target.value))}>
          {seasons.map(s => <option key={s} value={s}>Season {seasonNumber(s)}</option>)}
        </select>

        <select className="field" value={stage ?? 1} onChange={e => selectStage(Number(e.target.value))}>
          <option value={1}>Regular season</option>
          <option value={2}>Playoffs</option>
        </select>

        {weeks.length > 0 && (
          <div className="flex items-center gap-1">
            <button
              onClick={() => weekIdx > 0 && setWeekIndex(weeks[weekIdx - 1])}
              disabled={weekIdx <= 0}
              aria-label="Previous week"
              className="btn"
            >
              ‹
            </button>
            <select className="field" value={weekIndex ?? ''} onChange={e => setWeekIndex(Number(e.target.value))}>
              {weeks.map(w => <option key={w} value={w}>{weekLabel(stage, w)}</option>)}
            </select>
            <button
              onClick={() => weekIdx < weeks.length - 1 && setWeekIndex(weeks[weekIdx + 1])}
              disabled={weekIdx >= weeks.length - 1}
              aria-label="Next week"
              className="btn"
            >
              ›
            </button>
          </div>
        )}
      </PageHeader>

      <Tabs value={deserved ? 'deserved' : 'games'} onChange={setTab}
        tabs={[{ value: 'games', label: 'Games' }, { value: 'deserved', label: 'Who deserved it' }]} />

      {showChart && <DeservedTab key={weekIndex} season={season} stage={stage === 2 ? 'playoffs' : 'regular'} weekIndex={weekIndex} />}
      {!showChart && error && <div className="text-bad mb-4">{error}</div>}
      {!showChart && loading && <div className="text-muted">Loading…</div>}

      {!showChart && !loading && !error && (
        games.length === 0
          ? <p className="text-muted">No games found for this week.</p>
          : (
            <div className="border-b border-rule max-w-3xl">
              <div className="flex justify-end"><ExportMenu spec={exportSpec} /></div>
              <div className="grid grid-cols-[1fr_auto_1fr] gap-4 px-3 py-1.5 th">
                <span>Away</span>
                <span>Score</span>
                <span className="text-right">Home</span>
              </div>
              {games.map((g, i) => <GameRow key={g.gameId} game={g} i={i} />)}
            </div>
          )
      )}
    </div>
  )
}
