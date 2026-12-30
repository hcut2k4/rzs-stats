import InfoTip from '../components/InfoTip'
import { PYPAT_TIP } from '../utils/teamProfileCopy'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { getSeasons, getStandings, getEloGames, getEloRatings, getPlayoffPicture } from '../api/client'
import PageHeader from '../components/PageHeader'
import ExportMenu from '../components/ExportMenu'
import { TeamLogo } from '../components/TeamLogo'
import { recordText, teamColor, teamColorVars, teamGames } from '../utils/teamProfile'
import { seasonLabel } from '../utils/seasons'

const pct = v => (v * 100).toFixed(1) + '%'
const FORM = { W: 'bg-good', L: 'bg-bad', T: 'bg-muted' }
const FORM_GAMES = 5
const SCOPE = 'Record, PyPAT and last 5 are regular season only. Elo rank includes playoffs.'

// Madden's own division tiebreakers, as the playoff picture ranks them; null until a game has been played.
const maddenPlaces = picture => !picture?.gamesPlayed ? null
  : new Map(picture.conferences.flatMap(c => [...c.seeds, ...c.hunt]).map(r => [r.team.teamId, { division: r.divisionRank ?? 0, conference: r.seed ?? r.rank }]))

export default function TeamsPage() {
  const [data, setData] = useState(null)
  const [extras, setExtras] = useState({ games: [], ratings: [] })
  const [error, setError] = useState(false)

  useEffect(() => {
    let live = true
    getSeasons()
      .then(s => {
        if (!s.length) return { rows: [], season: null }
        const latest = s[s.length - 1]
        // Form and Elo rank are extras: the index still works if either fails.
        Promise.all([getEloGames(latest).catch(() => []), getEloRatings(latest).catch(() => [])])
          .then(([games, ratings]) => { if (live) setExtras({ games, ratings }) })
        return Promise.all([getStandings(latest), getPlayoffPicture(latest).catch(() => null)])
          .then(([rows, picture]) => ({ rows, season: latest, places: maddenPlaces(picture) }))
      })
      .then(d => { if (live) setData(d) })
      .catch(() => { if (live) setError(true) })
    return () => { live = false }
  }, [])

  const rows = data?.rows ?? []
  const season = data?.season ?? null
  const form = teamId => teamGames(extras.games, teamId).filter(g => !g.playoff).slice(-FORM_GAMES)
  const eloRank = teamId => extras.ratings.find(r => r.teamId === teamId)?.rank
  const divisions = [...new Set(rows.map(r => r.division))].sort()
  const places = data?.places && rows.every(r => data.places.has(r.teamId)) ? data.places : null
  const byPlace = places
    ? (a, b) => places.get(a.teamId).division - places.get(b.teamId).division || places.get(a.teamId).conference - places.get(b.teamId).conference
    : (a, b) => b.winPct - a.winPct || b.pythagoreanPat - a.pythagoreanPat
  const ordered = divisions.flatMap(d => rows.filter(r => r.division === d).sort(byPlace))
  const spec = season == null ? null : {
    name: 'Teams',
    qualifier: `${seasonLabel(season)} · grouped by division · ${places ? 'Madden tiebreaker order' : 'win % descending'} within each. ${SCOPE}`,
    description: 'Every team with its division, record, PyPAT, Elo rank and its last five regular-season results. ' + SCOPE,
    context: [{ kind: 'footnote', text: SCOPE }],
    rows: ordered,
    rowAccent: r => teamColor(r.primaryColor),
    cols: [
      { label: 'Division', desc: 'Conference and division.', text: r => r.division },
      { label: 'Team', desc: 'City plus nickname.', text: r => `${r.cityName} ${r.displayName}`, logo: r => r.abbrName },
      { label: 'Record', desc: 'Regular-season wins, losses and ties.', text: recordText },
      { label: 'PyPAT', desc: PYPAT_TIP, text: r => (r.gamesPlayed ? pct(r.pythagoreanPat) : ''), value: r => (r.gamesPlayed ? r.pythagoreanPat : null), z: '0.0%' },
      { label: 'Elo Rank', desc: 'Rank by Elo after the latest week, including playoffs.', text: r => String(eloRank(r.teamId) ?? ''), value: r => eloRank(r.teamId) ?? null, z: '0' },
      { label: 'Last 5', form: r => form(r.teamId).map(g => g.result), desc: 'Results of the last five regular-season games, oldest first.', text: r => form(r.teamId).map(g => g.result).join('') },
    ],
    api: { path: '/standings', params: { season }, note: `Grouped by division, then ${places ? `Madden tiebreaker order (divisionRank, then seed or rank) from /api/playoffs/picture?season=${season}` : 'win % and PyPAT descending'}. Elo rank from /api/elo/ratings?season=${season}; last five from /api/elo/games?season=${season}.` },
  }

  return (
    <div>
      <PageHeader title="Teams" qualifier={season == null ? null : `${seasonLabel(season)} · pick a team for its full profile. ${SCOPE}`}>
        {spec && <ExportMenu spec={spec} />}
      </PageHeader>
      <p className="text-xs text-muted mb-4"><InfoTip text={PYPAT_TIP}>PyPAT</InfoTip></p>
      {error && <p className="text-bad">Could not load teams.</p>}
      {!error && !data && <p className="text-muted">Loading…</p>}
      {data && !rows.length && <p className="text-muted">No teams yet. Run a sync from Admin.</p>}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-8">
        {divisions.map(d => (
          <section key={d} aria-label={d}>
            <h2 className="th px-0 border-b-2 border-rule mb-1">{d}</h2>
            <ul>
              {ordered.filter(r => r.division === d).map(r => {
                const recent = form(r.teamId)
                const rank = eloRank(r.teamId)
                return (
                  <li key={r.teamId}>
                    <Link to={`/teams/${r.abbrName}`} className="team-scope group flex items-center gap-3 py-2 pl-2 border-b border-line border-l-4 hover:bg-surface transition-colors"
                      style={{ ...teamColorVars(r.primaryColor), borderLeftColor: 'var(--team-c)' }}>
                      <TeamLogo abbr={r.abbrName} size={36} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-[11px] uppercase tracking-wide text-muted leading-none">{r.cityName}</span>
                        <span className="block font-display font-bold uppercase text-xl leading-tight group-hover:text-accent truncate">{r.displayName}</span>
                        {recent.length > 0 && (
                          <span className="flex gap-0.5 mt-0.5" aria-label={`Last ${recent.length} results ${recent.map(g => g.result).join(' ')}`}>
                            {recent.map(g => <span key={g.gameId ?? g.week} className={`w-1.5 h-2.5 rounded-sm ${FORM[g.result]}`} />)}
                          </span>
                        )}
                      </span>
                      <span className="text-right num pr-1">
                        <span className="block text-sm font-semibold">{recordText(r)}</span>
                        {r.gamesPlayed > 0 && <span className="block text-[11px] text-muted">{pct(r.pythagoreanPat)} PyPAT</span>}
                        {rank != null && <span className="block text-[11px] text-muted">Elo #{rank}</span>}
                      </span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
      </div>
    </div>
  )
}
