import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { LineChart, Line, XAxis, YAxis, ResponsiveContainer } from 'recharts'
import {
  getSeasons, getStandings, getAvailableWeeks, getGames, getPlayoffPicture,
  getEloHistory, getEloRatings, getEfficiency, getEloUpcoming, getQbLeaderboard, getWeeklyTrends,
} from '../api/client'
import { TeamLogo } from '../components/TeamLogo'
import PageHeader from '../components/PageHeader'
import ExportMenu from '../components/ExportMenu'
import { seasonLabel } from '../utils/seasons'
import { weekLabel, shortWeekName } from '../utils/playoffRounds'
import { isPlayoffView } from '../utils/playoffView'
import { SOS_TIP } from '../utils/siteCopy'
import { COLORS } from '../utils/chartColors'
import { lean, pct0, outlookText } from '../utils/eloLean'

const pct = v => (v == null ? '–' : (v * 100).toFixed(1) + '%')
const signed1 = v => (v == null ? '–' : (v > 0 ? '+' : '') + v.toFixed(1))
const n2 = v => (v == null ? '–' : v.toFixed(2))

function Card({ to, title, blurb, cta, actions, children }) {
  const card = (
    <Link
      to={to}
      className={`group border-t-2 border-rule pt-3 hover:bg-surface transition-colors -mx-2 px-2 pb-2 ${actions !== undefined ? 'col-start-1 row-start-1 row-span-5 grid grid-cols-[minmax(0,1fr)] grid-rows-subgrid' : 'flex flex-col'}`}
    >
      <h2 className="font-display font-bold uppercase text-xl leading-none group-hover:text-accent transition-colors">{title}</h2>
      <p className="text-sm text-muted mt-1 mb-3">{blurb}</p>
      {actions !== undefined && <div aria-hidden="true" />}
      <div className="flex-1">{children}</div>
      <span className="text-xs font-semibold uppercase tracking-wide text-muted group-hover:text-accent transition-colors mt-3">
        {cta} →
      </span>
    </Link>
  )
  if (actions === undefined) return card
  return (
    <section aria-label={title} className="home-action-card grid grid-cols-[minmax(0,1fr)] grid-rows-[auto_auto_auto_1fr_auto]">
      {card}
      <div className="relative col-start-1 row-start-3 justify-self-end">{actions}</div>
    </section>
  )
}

function Rows({ loading, empty, children }) {
  if (loading) return <p className="text-sm text-muted">Loading…</p>
  if (empty) return <p className="text-sm text-muted">No data yet.</p>
  return <div className="divide-y divide-line border-y border-line overflow-x-auto">{children}</div>
}

const rowClass = 'flex items-center gap-2 py-1.5 text-sm'

function StandingsCard({ season, standings, loading }) {
  const top = [...standings]
    .filter(s => s.pythagoreanPat != null)
    .sort((a, b) => b.pythagoreanPat - a.pythagoreanPat)
    .slice(0, 5)

  return (
    <Card
      to="/standings"
      title="Standings"
      blurb={season == null ? 'PyPAT, Luck and strength of schedule.' : `${seasonLabel(season)}, ranked by PyPAT: the share of games each team would be expected to win from points scored and allowed.`}
      cta="Full standings"
    >
      <Rows loading={loading} empty={!top.length}>
        <div className="flex items-center gap-2 py-1 text-xs font-semibold uppercase tracking-wide text-muted">
          <span className="w-4">#</span>
          <span className="flex-1">Team</span>
          <span className="w-14 text-right">PyPAT</span>
          <span className="w-12 text-right">Luck</span>
        </div>
        {top.map((s, i) => (
          <div key={s.teamId} className={rowClass}>
            <span className="w-4 text-muted num">{i + 1}</span>
            <TeamLogo abbr={s.abbrName} size={20} />
            <span className="flex-1 font-semibold truncate">{s.displayName}</span>
            <span className="w-14 text-right num font-semibold">{pct(s.pythagoreanPat)}</span>
            <span className={`w-12 text-right num ${s.winDiff > 0 ? 'text-good' : s.winDiff < 0 ? 'text-bad' : 'text-muted'}`}>
              {signed1(s.winDiff)}
            </span>
          </div>
        ))}
      </Rows>
    </Card>
  )
}

function GamesCard({ games, week, stage = 1, loading }) {
  const shown = stage === 2 ? games : games.slice(0, 5)

  return (
    <Card
      to="/games"
      title="Games"
      blurb={week == null ? 'Results week by week.' : `Latest results — ${weekLabel(stage, week)}.`}
      cta="All games"
    >
      <Rows loading={loading} empty={!shown.length}>
        {shown.map(g => {
          const homeWon = g.homeScore > g.awayScore
          const awayWon = g.awayScore > g.homeScore
          return (
            <div key={g.gameId} className={rowClass}>
              <TeamLogo abbr={g.awayTeam?.abbrName} size={20} />
              <span className={`w-10 ${awayWon ? 'font-bold' : 'text-muted'}`}>{g.awayTeam?.abbrName}</span>
              <span className={`w-7 text-right num ${awayWon ? 'font-bold' : 'text-muted'}`}>{g.awayScore ?? '–'}</span>
              <span className="text-[10px] text-muted">@</span>
              <span className={`w-7 num ${homeWon ? 'font-bold' : 'text-muted'}`}>{g.homeScore ?? '–'}</span>
              <TeamLogo abbr={g.homeTeam?.abbrName} size={20} />
              <span className={`flex-1 ${homeWon ? 'font-bold' : 'text-muted'}`}>{g.homeTeam?.abbrName}</span>
            </div>
          )
        })}
      </Rows>
    </Card>
  )
}

function EloCard({ ratings, loading }) {
  const top = [...ratings].sort((a, b) => b.elo - a.elo).slice(0, 5)
  const riser = [...ratings].sort((a, b) => b.change - a.change)[0]

  return (
    <Card to="/elo" title="Elo" blurb="Team strength that carries across seasons. 1500 is the league average." cta="Elo ratings">
      <Rows loading={loading} empty={!top.length}>
        <div className="flex items-center gap-2 py-1 text-xs font-semibold uppercase tracking-wide text-muted">
          <span className="w-4">#</span>
          <span className="flex-1">Team</span>
          <span className="w-14 text-right">Elo</span>
          <span className="w-12 text-right">Change</span>
        </div>
        {top.map((r, i) => (
          <div key={r.teamId ?? r.abbrName} className={rowClass}>
            <span className="w-4 text-muted num">{i + 1}</span>
            <TeamLogo abbr={r.abbrName} size={20} />
            <span className="flex-1 font-semibold truncate">{r.displayName ?? r.abbrName}</span>
            <span className="w-14 text-right num font-semibold">{Math.round(r.elo)}</span>
            <span className={`w-12 text-right num ${r.change > 0 ? 'text-good' : r.change < 0 ? 'text-bad' : 'text-muted'}`}>
              {signed1(r.change)}
            </span>
          </div>
        ))}
        {riser && riser.change > 0 && (
          <p className="text-xs text-muted pt-1.5">
            Biggest riser: <span className="text-ink font-semibold">{riser.abbrName}</span> {signed1(riser.change)}
          </p>
        )}
      </Rows>
    </Card>
  )
}

function EfficiencyCard({ season, rows, loading }) {
  const top = rows.slice(0, 5)

  return (
    <Card
      to="/efficiency"
      title="Efficiency"
      blurb="Net points per drive: what the offense scores minus what the defense allows, per possession. Regular season only."
      cta="Team efficiency"
    >
      <Rows loading={loading} empty={!top.length}>
        <div className="flex items-center gap-2 py-1 text-xs font-semibold uppercase tracking-wide text-muted">
          <span className="w-4">#</span>
          <span className="flex-1">Team</span>
          <span className="w-14 text-right">Net Pts/Drive</span>
        </div>
        {top.map((r, i) => (
          <div key={r.teamId} className={rowClass}>
            <span className="w-4 text-muted num">{i + 1}</span>
            <TeamLogo abbr={r.abbrName} size={20} />
            <span className="flex-1 font-semibold truncate">{r.displayName}</span>
            <span className="w-14 text-right num font-semibold">{r.netPointsPerDrive == null ? '\u2014' : (r.netPointsPerDrive > 0 ? '+' : '') + r.netPointsPerDrive.toFixed(2)}</span>
          </div>
        ))}
      </Rows>
    </Card>
  )
}

function QbCard({ season, qbs, loading }) {
  const top = qbs.slice(0, 5)

  return (
    <Card
      to="/qb"
      title="QBs"
      blurb={season == null ? 'Quarterbacks ranked by TANY/A.' : `${seasonLabel(season)} quarterbacks by TANY/A: yards per dropback or carry, with touchdowns, turnovers and sacks built in. Regular season only.`}
      cta="QB leaderboard"
    >
      <Rows loading={loading} empty={!top.length}>
        <div className="flex items-center gap-2 py-1 text-xs font-semibold uppercase tracking-wide text-muted">
          <span className="w-4">#</span>
          <span className="flex-1">QB</span>
          <span className="w-14 text-right">TANY/A</span>
        </div>
        {top.map((r, i) => (
          <div key={r.rosterId} className={rowClass}>
            <span className="w-4 text-muted num">{r.rank ?? i + 1}</span>
            <TeamLogo abbr={r.teamAbbr} size={20} />
            <span className="flex-1 font-semibold truncate">{r.playerName}</span>
            <span className="w-14 text-right num font-semibold">{n2(r.tanya)}</span>
          </div>
        ))}
      </Rows>
    </Card>
  )
}

function TrendsCard({ season, weekly, loading }) {
  const names = weekly.length
    ? [...(weekly[weekly.length - 1].standings ?? [])]
        .filter(s => s.pythagoreanPat != null)
        .sort((a, b) => b.pythagoreanPat - a.pythagoreanPat)
        .slice(0, 4)
        .map(s => s.displayName)
    : []

  const chartData = weekly.map(d => {
    const point = { week: d.weekIndex + 1 }
    d.standings.forEach(s => { if (names.includes(s.displayName)) point[s.displayName] = s.pythagoreanPat })
    return point
  })

  return (
    <Card
      to="/standings?tab=weekly"
      title="Trends"
      blurb={season == null ? 'Season history and weekly progression.' : `How the top 4 teams' PyPAT has moved this season, week by week.`}
      cta="Week by week"
    >
      <Rows loading={loading} empty={chartData.length < 2}>
        <div className="h-36 py-2">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
              <XAxis dataKey="week" tick={{ fill: 'rgb(var(--muted))', fontSize: 10 }} stroke="rgb(var(--line))" />
              <YAxis
                domain={[0, 1]}
                width={32}
                tickFormatter={v => v.toFixed(1)}
                tick={{ fill: 'rgb(var(--muted))', fontSize: 10 }}
                stroke="rgb(var(--line))"
              />
              {names.map((name, i) => (
                <Line
                  key={name}
                  type="monotone"
                  dataKey={name}
                  stroke={COLORS[i % COLORS.length]}
                  strokeWidth={2}
                  dot={false}
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
        <div className="flex flex-wrap gap-x-3 gap-y-1 pt-1.5 text-xs">
          {names.map((name, i) => (
            <span key={name} className="flex items-center gap-1 text-muted">
              <span className="w-2.5 h-0.5" style={{ backgroundColor: COLORS[i % COLORS.length] }} />
              {name}
            </span>
          ))}
        </div>
      </Rows>
    </Card>
  )
}

const BEST_GAMES_BLURB = 'The closest unplayed games over the next two weeks.'
const bestGrid = 'grid min-w-[440px] grid-cols-[2.5rem_minmax(0,1fr)_3.5rem_4rem_4.5rem] items-center gap-2'

const shortWeek = w => (w >= 18 ? shortWeekName(w) : `Wk ${w + 1}`)
const qualifierWeek = w => (w >= 18 ? weekLabel(2, w) : `Wk ${w + 1}`)

function BestGames({ upcoming, loading, playoffView }) {
  const season = Math.max(...upcoming.map(g => g.season))
  const seasonGames = upcoming.filter(g => g.season === season)
  const weeks = [...new Set(seasonGames.map(g => g.week))].sort((a, b) => a - b).slice(0, playoffView ? 1 : 2)
  const sorted = seasonGames
    .filter(g => weeks.includes(g.week))
    .map(game => ({ game, l: lean(game) }))
    .sort((a, b) => a.l.prob - b.l.prob || a.game.week - b.game.week)
  const best = playoffView ? sorted : sorted.slice(0, 5)
  if (playoffView && !loading && !best.length) return null
  const roundLabel = weeks.length ? (qualifierWeek(weeks[0]) === 'Super Bowl' ? 'Super Bowl' : `${qualifierWeek(weeks[0])} round`) : null
  const blurb = playoffView && roundLabel ? `Every unplayed game in the ${roundLabel}, closest first.` : BEST_GAMES_BLURB

  const exportSpec = {
    name: 'Best Games Ahead',
    qualifier: `${seasonLabel(season)} · ${weeks.map(qualifierWeek).join('–')} · ${best.length} games · closest first`,
    description: playoffView
      ? 'Every unplayed game in the current playoff round of the latest season, ranked by the favorite’s win probability, closest to a coin flip first.'
      : 'The five closest unplayed games in the two earliest unplayed weeks of the latest season. Games are ranked by the favorite’s win probability, closest to a coin flip first.',
    context: [{ kind: 'summary', text: blurb }, { kind: 'footnote', text: outlookText() }],
    rows: best,
    cols: [
      { label: 'Week', desc: 'The scheduled week or playoff round.', text: ({ game }) => shortWeek(game.week) },
      { label: 'Away', desc: 'The visiting team abbreviation.', tone: ({ l }) => l.tossUp || !l.homeFav ? 'ink' : 'muted', weight: ({ l }) => l.tossUp || !l.homeFav ? 'bold' : 'normal', logo: ({ game }) => game.awayTeam.abbrName, text: ({ game }) => game.awayTeam.abbrName },
      { label: 'Home', desc: 'The home team abbreviation.', tone: ({ l }) => l.tossUp || l.homeFav ? 'ink' : 'muted', weight: ({ l }) => l.tossUp || l.homeFav ? 'bold' : 'normal', logo: ({ game }) => game.homeTeam.abbrName, text: ({ game }) => game.homeTeam.abbrName },
      { label: 'Favored', desc: 'The abbreviation of the team with the higher win probability; the home team wins a tie.', weight: () => 'bold', text: ({ l }) => l.leansTo.abbrName },
      { label: 'Favored Win Prob', desc: 'The favored team’s Elo win probability.', text: ({ l }) => pct0(l.prob), value: ({ l }) => l.prob, z: '0%' },
      { label: 'Outlook', desc: outlookText(), text: ({ l }) => l.tier.label, image: { text: () => ' ' }, badges: ({ l }) => [{ kind: 'chip', text: l.tier.label, tone: 'ink' }], color: ({ l }) => l.shade },
    ],
    api: {
      path: '/elo/upcoming', params: {},
      note: playoffView
        ? 'This card shows every unplayed game in the current playoff round of the latest season, computed client-side from /api/elo/upcoming and sorted by closeness (|home win prob - 0.5|).'
        : 'This card shows the 5 closest games in the two earliest unplayed weeks of the latest season, computed client-side from the full upcoming list. To reproduce it, fetch /api/elo/upcoming, keep the latest season and the two earliest unplayed weeks, sort by closeness (|home win prob - 0.5|), then week ascending for ties, and take 5 games.',
      fields: {
        Week: 'week formatted as a week label or playoff round.',
        Away: 'awayTeam.abbrName', Home: 'homeTeam.abbrName',
        Favored: 'homeTeam.abbrName when homeWinProbability >= awayWinProbability; otherwise awayTeam.abbrName.',
        'Favored Win Prob': 'max(homeWinProbability, awayWinProbability).',
        Outlook: 'Apply the documented probability tiers to the favored win probability.',
      },
    },
  }

  return (
    <Card to="/elo?tab=games" title="Best Games Ahead" blurb={blurb} cta="All projected games" actions={!loading && best.length > 0 && <ExportMenu spec={exportSpec} />}>
      <Rows loading={loading} empty={!best.length}>
        <div className={`${bestGrid} py-1 text-xs font-semibold uppercase tracking-wide text-muted`}>
          <span>Week</span>
          <span>Matchup</span>
          <span className="text-right">Favorite</span>
          <span className="text-right">Win prob.</span>
          <span className="text-center">Outlook</span>
        </div>
        {best.map(({ game: g, l }) => (
          <div key={g.gameId} className={`${bestGrid} py-1.5 text-sm`}>
            <span className="text-muted text-xs tabular-nums">{shortWeek(g.week)}</span>
            <span className="flex items-center gap-1.5 min-w-0">
              <TeamLogo abbr={g.awayTeam.abbrName} size={18} />
              <span className={l.tossUp ? 'font-semibold' : !l.homeFav ? 'font-semibold' : 'text-muted'}>{g.awayTeam.abbrName}</span>
              <span className="text-muted text-[10px] shrink-0">@</span>
              <TeamLogo abbr={g.homeTeam.abbrName} size={18} />
              <span className={l.tossUp ? 'font-semibold' : l.homeFav ? 'font-semibold' : 'text-muted'}>{g.homeTeam.abbrName}</span>
            </span>
            <span className="text-right font-semibold">{l.leansTo.abbrName}</span>
            <span className="text-right num">{pct0(l.prob)}</span>
            <span
              className="rounded text-center text-[10px] font-semibold uppercase tracking-wide leading-tight px-1 py-1 whitespace-nowrap"
              style={{ backgroundColor: l.shade }}
            >
              {l.tier.label}
            </span>
          </div>
        ))}
      </Rows>
      <p className="text-xs text-muted mt-2">{outlookText()}</p>
    </Card>
  )
}

const DEFINITIONS = [
  ['PyPAT', 'Expected win share from points scored and allowed. 50% is average.'],
  ['Luck', "Wins above or below PyPAT's expectation. Big gaps tend not to last."],
  ['SoS', SOS_TIP],
  ['Elo', 'Strength that carries across seasons. 1500 is the league average.'],
  ['TANY/A', 'Yards per dropback or carry, with touchdowns, turnovers and sacks built in.'],
]

function AboutCard() {
  return (
    <Card to="/about" title="About" blurb="What every number on this site means." cta="Stat definitions">
      <div className="divide-y divide-line border-y border-line">
        {DEFINITIONS.map(([name, def]) => (
          <div key={name} className="py-1.5 text-sm">
            <span className="font-semibold">{name}</span>
            <span className="text-muted"> — {def}</span>
          </div>
        ))}
      </div>
    </Card>
  )
}

export default function HomePage() {
  const [season, setSeason] = useState(null)
  const [standings, setStandings] = useState([])
  const [games, setGames] = useState([])
  const [week, setWeek] = useState(null)
  const [gamesStage, setGamesStage] = useState(1)
  const [playoffView, setPlayoffView] = useState(false)
  const [ratings, setRatings] = useState([])
  const [qbs, setQbs] = useState([])
  const [efficiency, setEfficiency] = useState([])
  const [weekly, setWeekly] = useState([])
  const [upcoming, setUpcoming] = useState([])
  const [pending, setPending] = useState({ standings: true, games: true, elo: true, qb: true, efficiency: true, trends: true, upcoming: true })

  const done = key => setPending(p => ({ ...p, [key]: false }))

  useEffect(() => {
    let live = true
    getSeasons()
      .then(s => {
        if (!live || !s.length) {
          if (live) setPending(p => ({ ...p, standings: false, games: false, qb: false, efficiency: false, trends: false }))
          return
        }
        const latest = s[s.length - 1]
        setSeason(latest)

        getStandings(latest).then(d => { if (live) setStandings(d) }).finally(() => live && done('standings'))

        Promise.all([
          Promise.resolve().then(() => getPlayoffPicture(latest, 'madden')).catch(() => null),
          Promise.resolve().then(() => getAvailableWeeks(latest, 1)).catch(() => []),
          Promise.resolve().then(() => getAvailableWeeks(latest, 2)).catch(() => []),
        ])
          .then(([picture, regWeeks, playoffWeeks]) => {
            if (!live) return
            const inPlayoffs = isPlayoffView(picture)
            setPlayoffView(inPlayoffs)
            const stage = inPlayoffs && playoffWeeks?.length ? 2 : 1
            const weeks = stage === 2 ? playoffWeeks : regWeeks
            const last = weeks?.length ? weeks[weeks.length - 1] : null
            setGamesStage(stage)
            setWeek(last)
            if (last == null) return
            return getGames(latest, stage, last).then(g => {
              if (live) setGames(inPlayoffs && stage === 2 ? g.filter(game => game.status >= 2) : g)
            })
          })
          .finally(() => live && done('games'))

        getQbLeaderboard({ scope: 'season', season: latest, stage: 'regular' })
          .then(d => { if (live) setQbs(d) })
          .finally(() => live && done('qb'))

        getEfficiency(latest, 'regular')
          .then(d => { if (live) setEfficiency(d) })
          .catch(() => { if (live) setEfficiency([]) })
          .finally(() => live && done('efficiency'))

        getWeeklyTrends(latest).then(d => { if (live) setWeekly(d) }).finally(() => live && done('trends'))
      })
      .catch(() => live && setPending(p => ({ ...p, standings: false, games: false, qb: false, efficiency: false, trends: false })))

    getEloUpcoming()
      .then(u => { if (live) setUpcoming(u) })
      .catch(() => { if (live) setUpcoming([]) })
      .finally(() => live && done('upcoming'))

    getEloHistory()
      .then(h => {
        if (!live || !h.length) { if (live) done('elo'); return }
        const last = h.reduce((m, r) => (r.season > m.season || (r.season === m.season && r.week > m.week) ? r : m))
        return getEloRatings(last.season, last.week).then(r => { if (live) setRatings(r) })
      })
      .finally(() => live && done('elo'))

    return () => { live = false }
  }, [])

  return (
    <div>
      <PageHeader
        title="RZS Stats"
        qualifier={season == null ? 'Red Zone Sports' : `Red Zone Sports — ${seasonLabel(season)}`}
        takeaway="Records can lie. Close games swing on a bounce or two, so a 9-8 team can be better than a 10-7 one. PyPAT, Elo and strength of schedule show who is actually playing well and who has just been lucky."
      />

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-8">
        <BestGames upcoming={upcoming} loading={pending.upcoming} playoffView={playoffView} />
        <StandingsCard season={season} standings={standings} loading={pending.standings} />
        <EfficiencyCard season={season} rows={efficiency} loading={pending.efficiency} />
        <GamesCard games={games} week={week} stage={gamesStage} loading={pending.games} />
        <EloCard ratings={ratings} loading={pending.elo} />
        <QbCard season={season} qbs={qbs} loading={pending.qb} />
        <TrendsCard season={season} weekly={weekly} loading={pending.trends} />
        <AboutCard />
      </div>
    </div>
  )
}
