import { Link } from 'react-router-dom'
import { seasonLabel, seasonNumber } from '../../utils/seasons'
import { weekName } from '../../utils/playoffRounds'
import { recordText } from '../../utils/teamProfile'
import { IMAGE } from '../../utils/tableImage'
import { loadLogo } from '../../utils/teamLogo'
import ExportMenu from '../ExportMenu'
import { TeamLogo } from '../TeamLogo'
import PlayoffError from './PlayoffError'
import { teamMarker } from './ClinchBadge'

export const CONFERENCE_ORDER = ['NFC', 'AFC']
export const DIVISION_ORDER = ['West', 'South', 'North', 'East']

export const seedWord = state => state === 'out' ? 'Out' : state === 'safe' ? 'Clinched better' : 'Possible'

const SEED_NOTE = 'Marks are proven under Madden 27 tiebreak rules, not simulated probabilities. Early in the season with many games left, marks rely on win-loss records alone, so some still-possible seeds may already be unreachable.'

const SEED_GUIDE = [
  { label: 'Layout', desc: 'NFC on the left and AFC on the right, ordered West, South, North, East. Teams within each division follow current division rank.' },
  { label: '1–7 (green)', desc: 'Possible — not ruled out for this conference seed.' },
  { label: 'X (red)', desc: 'Out — proven impossible for this team to finish at this seed.' },
  { label: 'Check (green)', desc: 'Clinched better — proven certain to finish at a better seed.' },
]

export function SeedIcon({ state }) {
  if (state === 'out') {
    return (
      <svg aria-hidden="true" viewBox="0 0 16 16" className="w-2.5 h-2.5 sm:w-3 sm:h-3 shrink-0 text-bad" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
        <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
      </svg>
    )
  }
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className="w-2.5 h-2.5 sm:w-3 sm:h-3 shrink-0 text-good" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 8.5l3.5 3.5L13 4.5" />
    </svg>
  )
}

export function buildSeedGrid(picture, clinch) {
  if (!picture?.conferences?.length) return []
  return CONFERENCE_ORDER.map(confName => {
    const conf = picture.conferences.find(c => c.name === confName)
    const all = conf ? [...conf.seeds, ...conf.hunt] : []
    const divisions = DIVISION_ORDER.map(div => {
      const fullName = `${confName} ${div}`
      const teams = all
        .filter(r => r.division === fullName)
        .sort((a, b) => (a.divisionRank ?? a.seed ?? a.rank ?? 99) - (b.divisionRank ?? b.seed ?? b.rank ?? 99) || a.team.abbrName.localeCompare(b.team.abbrName))
        .map(r => {
          const marker = teamMarker(clinch, r.team.teamId)
          return { ...r, conference: confName, seeds: marker?.seeds }
        })
      return { name: fullName, label: div, teams }
    })
    return { name: confName, divisions }
  })
}

export async function drawSeedsPanel(ctx, width, conferences) {
  const allTeams = conferences.flatMap(c => c.divisions.flatMap(d => d.teams))
  const loaded = await Promise.all(allTeams.map(async t => [t.team.abbrName, await loadLogo(t.team.abbrName)]))
  const logos = new Map(loaded)

  const padX = 16
  const midX = width / 2
  const dividerGap = 16
  const confW = midX - padX - dividerGap
  const confHeaderH = 26
  const divLabelH = 18
  const teamBlockH = 74
  const divGap = 10
  const rowStride = divLabelH + teamBlockH + divGap
  const height = confHeaderH + DIVISION_ORDER.length * rowStride + 4

  return {
    height,
    draw(drawCtx) {
      drawCtx.save()
      drawCtx.textBaseline = 'middle'

      drawCtx.strokeStyle = IMAGE.rule
      drawCtx.lineWidth = 1.5
      drawCtx.beginPath()
      drawCtx.moveTo(midX, 4)
      drawCtx.lineTo(midX, height - 4)
      drawCtx.stroke()

      conferences.forEach((conf, ci) => {
        const left = ci === 0 ? padX : midX + dividerGap
        drawCtx.fillStyle = IMAGE.ink
        drawCtx.font = 'bold 16px sans-serif'
        drawCtx.textAlign = 'center'
        drawCtx.fillText(conf.name, left + confW / 2, 13)

        conf.divisions.forEach((div, di) => {
          const y = confHeaderH + di * rowStride
          if (di > 0) {
            drawCtx.strokeStyle = IMAGE.line
            drawCtx.lineWidth = 1
            drawCtx.beginPath()
            drawCtx.moveTo(left, y - divGap / 2)
            drawCtx.lineTo(left + confW, y - divGap / 2)
            drawCtx.stroke()
          }
          drawCtx.fillStyle = IMAGE.muted
          drawCtx.font = '600 11px sans-serif'
          drawCtx.textAlign = 'left'
          drawCtx.fillText(div.label.toUpperCase(), left, y + 9)

          const cellW = confW / 4
          div.teams.forEach((row, ti) => {
            const cx = left + ti * cellW + cellW / 2
            const logo = logos.get(row.team.abbrName)
            const logoY = y + divLabelH + 2
            if (logo) drawCtx.drawImage(logo, cx - 18, logoY, 36, 36)

            drawCtx.textAlign = 'center'
            drawCtx.font = '600 10px sans-serif'
            drawCtx.fillStyle = IMAGE.ink
            drawCtx.fillText(`${row.team.abbrName} ${recordText(row)}`, cx, logoY + 46)

            const slotW = Math.min(14, (cellW - 6) / 7)
            const startX = cx - (slotW * 7) / 2 + slotW / 2
            const markY = logoY + 62
            row.seeds.forEach((state, si) => {
              const mx = startX + si * slotW
              if (state === 'out') {
                drawCtx.strokeStyle = IMAGE.bad
                drawCtx.lineWidth = 1.8
                drawCtx.lineCap = 'round'
                drawCtx.beginPath()
                drawCtx.moveTo(mx - 3.5, markY - 3.5)
                drawCtx.lineTo(mx + 3.5, markY + 3.5)
                drawCtx.moveTo(mx + 3.5, markY - 3.5)
                drawCtx.lineTo(mx - 3.5, markY + 3.5)
                drawCtx.stroke()
              } else if (state === 'safe') {
                drawCtx.strokeStyle = IMAGE.good
                drawCtx.lineWidth = 1.8
                drawCtx.lineCap = 'round'
                drawCtx.lineJoin = 'round'
                drawCtx.beginPath()
                drawCtx.moveTo(mx - 4, markY + 0.5)
                drawCtx.lineTo(mx - 1, markY + 3.5)
                drawCtx.lineTo(mx + 4, markY - 3.5)
                drawCtx.stroke()
              } else {
                drawCtx.fillStyle = IMAGE.good
                drawCtx.font = 'bold 11px sans-serif'
                drawCtx.textAlign = 'center'
                drawCtx.fillText(String(si + 1), mx, markY)
              }
            })
          })
        })
      })

      drawCtx.restore()
    },
  }
}

export function seedsExportSpec(picture, conferences) {
  const rows = conferences.flatMap(c => c.divisions.flatMap(d => d.teams))
  const progress = picture.throughWeek == null ? '' : ` after ${weekName(picture.throughWeek)}`
  const qualifier = `${seasonLabel(picture.season)}${progress} · Proven seed possibilities`
  return {
    name: 'Playoff seeds',
    qualifier,
    description: 'Proven conference seed possibilities for every team, ordered by division and current division rank.',
    rows,
    context: [
      {
        kind: 'legend',
        items: [
          { label: 'Number = Possible', swatch: IMAGE.good },
          { label: 'Out of seed', mark: { goal: 'playoffs', state: 'eliminated' } },
          { label: 'Clinched better seed', mark: { goal: 'playoffs', state: 'clinched' } },
        ],
      },
    ],
    notes: [SEED_NOTE],
    guide: SEED_GUIDE,
    cols: [
      { label: 'Conference', desc: 'Conference (NFC or AFC).', text: r => r.conference },
      { label: 'Division', desc: 'Division name.', text: r => r.division },
      { label: 'Team', desc: 'Team name.', text: r => r.team.displayName, logo: r => r.team.abbrName, weight: () => 'bold' },
      { label: 'Abbr', desc: 'Team abbreviation.', text: r => r.team.abbrName },
      { label: 'Record', desc: 'Completed regular-season record.', text: recordText },
      ...Array.from({ length: 7 }, (_, i) => ({
        label: `Seed ${i + 1}`,
        desc: `Proven status for conference seed ${i + 1}: Possible, Out, or Clinched better.`,
        text: r => seedWord(r.seeds[i]),
      })),
    ],
    image: { width: 920, draw: (ctx, width) => drawSeedsPanel(ctx, width, conferences) },
    api: {
      path: '/playoffs/clinch',
      params: { season: picture.season, rules: picture.rules },
      note: 'Combined with /playoffs/picture for division, record and division rank; ordered NFC then AFC, divisions West, South, North, East, by divisionRank.',
      fields: {
        Conference: 'picture conferences[].name',
        Division: 'picture division',
        Team: 'team.displayName',
        Abbr: 'team.abbrName',
        Record: 'picture wins-losses[-ties]',
        'Seed 1–7': 'teams[].seeds[0..6] (null = Possible, out = Out, safe = Clinched better)',
      },
    },
  }
}

export default function SeedsTab({ picture, clinch }) {
  const data = picture?.data
  const failed = load => <PlayoffError error={load.error} retry={load.retry}>Could not load playoff seeds.</PlayoffError>

  if (picture?.loading) return <p className="text-muted">Loading…</p>
  if (picture?.error) return failed(picture)

  const hasRows = data?.conferences?.some(c => c.seeds.length || c.hunt.length)
  if (!data || data.throughWeek == null || !hasRows) {
    return <p className="text-muted">No playoff seeds yet. Completed regular-season games will appear here.</p>
  }

  if (clinch?.loading) return <p className="text-muted">Loading…</p>
  if (clinch?.error) return failed(clinch)

  const conferences = buildSeedGrid(data, clinch?.data)
  if (conferences.some(c => c.divisions.some(d => d.teams.some(t => t.seeds?.length !== 7)))) {
    return <p className="text-muted">Seed marks are unavailable right now.</p>
  }
  const spec = seedsExportSpec(data, conferences)

  return (
    <section aria-label="Elimination grid" className="min-w-0">
      <div className="flex items-center justify-between flex-wrap gap-2 mb-2">
        <h2 className="font-display font-bold uppercase text-xl leading-none">Elimination grid</h2>
        <ExportMenu spec={spec} />
      </div>
      <div aria-label="Seed key" className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted mb-4">
        <span className="inline-flex items-center gap-1"><span className="font-semibold text-good num" aria-hidden="true">1–7</span> Number = Possible</span>
        <span className="inline-flex items-center gap-1"><SeedIcon state="out" /> Out of seed</span>
        <span className="inline-flex items-center gap-1"><SeedIcon state="safe" /> Clinched better seed</span>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-y-8 lg:gap-y-0 lg:divide-x lg:divide-rule border-t border-rule pt-4">
        {conferences.map((conf, ci) => (
          <section key={conf.name} aria-label={`${conf.name} seeds`} className={ci === 0 ? 'min-w-0 lg:pr-6' : 'min-w-0 lg:pl-6'}>
            <h3 className="font-display font-extrabold uppercase text-2xl tracking-wide mb-3 text-center">{conf.name}</h3>
            {conf.divisions.map((div, di) => (
              <div key={div.name} className={di > 0 ? 'border-t border-line pt-3 mt-3' : ''}>
                <h4 className="text-xs font-semibold uppercase tracking-wide text-muted mb-2">{div.label}</h4>
                <ul className="grid grid-cols-4 gap-1.5 sm:gap-2 list-none p-0 m-0" aria-label={div.name}>
                  {div.teams.map(row => (
                    <li key={row.team.teamId} className="flex flex-col items-center text-center min-w-0">
                      <Link
                        to={`/teams/${row.team.abbrName}?season=${seasonNumber(data.season)}`}
                        aria-label={`${row.team.displayName} (${recordText(row)})`}
                        className="group flex flex-col items-center gap-1 hover:text-accent"
                      >
                        <TeamLogo abbr={row.team.abbrName} size={40} />
                        <span className="text-[11px] leading-tight text-muted group-hover:text-accent num">
                          <span className="font-semibold text-ink group-hover:text-accent">{row.team.abbrName}</span>{' '}
                          <span>{recordText(row)}</span>
                        </span>
                      </Link>
                      <div className="grid grid-cols-7 items-center justify-items-center w-full max-w-[112px] mt-1 text-[11px] sm:text-xs font-semibold num leading-none" aria-label={`${row.team.displayName} seeds`}>
                        {row.seeds.map((state, si) => {
                          const seed = si + 1
                          const word = seedWord(state)
                          return (
                            <span key={seed} className="inline-flex items-center justify-center h-4">
                              {state === 'out'
                                ? <SeedIcon state="out" />
                                : state === 'safe'
                                  ? <SeedIcon state="safe" />
                                  : <span className="text-good" aria-hidden="true">{seed}</span>}
                              <span className="sr-only">{`Seed ${seed}: ${word}`}</span>
                            </span>
                          )
                        })}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </section>
        ))}
      </div>
    </section>
  )
}
