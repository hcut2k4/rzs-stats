import { beforeEach, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import TeamsPage from '../pages/TeamsPage'
import SeasonHistoryTab from '../components/SeasonHistoryTab'
import * as client from '../api/client'
import { rowsScope, expectExportParity, recordingCanvas } from './exportParity'
import { toRows } from '../utils/exportTable'
import { layoutTable } from '../utils/tableImage'
import { teamColor } from '../utils/teamProfile'

vi.mock('../api/client')
const { specs } = vi.hoisted(() => ({ specs: new Map() }))
vi.mock('../components/ExportMenu', () => ({ default: ({ spec }) => { specs.set(spec.name, spec); return null } }))

const teams = [
  { teamId: 1, cityName: 'Buffalo', displayName: 'Bills', division: 'AFC East', abbrName: 'BUF', primaryColor: '255', wins: 10, losses: 2, ties: 1, winPct: 0.8077, gamesPlayed: 13, pythagoreanPat: 0.71423, winDiff: 1.215 },
  { teamId: 2, cityName: 'New England', displayName: 'Patriots', division: 'AFC East', abbrName: 'NE', primaryColor: '16711680', wins: 3, losses: 10, ties: 0, winPct: 0.2308, gamesPlayed: 13, pythagoreanPat: 0.31236, winDiff: -1.215 },
  { teamId: 3, cityName: 'Seattle', displayName: 'Seahawks', division: 'NFC West', abbrName: 'SEA', primaryColor: '65280', wins: 0, losses: 0, ties: 0, winPct: 0, gamesPlayed: 0, pythagoreanPat: null, winDiff: null },
]

beforeEach(() => {
  vi.resetAllMocks()
  specs.clear()
  client.getSeasons.mockResolvedValue([5])
  client.getEloRatings.mockResolvedValue([{ teamId: 1, rank: 2 }, { teamId: 2, rank: 30 }])
  client.getEloGames.mockResolvedValue([
    { gameId: 1, season: 5, week: 0, homeTeam: teams[0], awayTeam: teams[1], homeScore: 20, awayScore: 10, homeWinProbability: 0.6, awayWinProbability: 0.4 },
    { gameId: 2, season: 5, week: 1, homeTeam: teams[0], awayTeam: teams[1], homeScore: 7, awayScore: 7 },
    { gameId: 3, season: 5, week: 18, homeTeam: teams[0], awayTeam: teams[1], homeScore: 7, awayScore: 10, homeWinProbability: 0.6, awayWinProbability: 0.4 },
  ])
})

it.each([false, true])('preserves division order, accents and regular-season form with reversed API order: %s', async reverse => {
  client.getStandings.mockResolvedValue(reverse ? [...teams].reverse() : teams)
  const { container } = render(<MemoryRouter><TeamsPage /></MemoryRouter>)
  await waitFor(() => expect(specs.get('Teams')?.cols.find(c => c.label === 'Last 5').text(teams[0])).toBe('WT'))
  const spec = specs.get('Teams')
  expect(spec.rows.map(r => r.teamId)).toEqual([1, 2, 3])
  expect(toRows(spec)[1]).toEqual(['AFC East', 'Buffalo Bills', '10-2-1', '0.71423', '2', 'WT'])
  expect(toRows(spec)[3].slice(3)).toEqual(['', '', ''])
  const links = [...container.querySelectorAll('li a')]
  await expectExportParity({ surface: 'teams', container, spec, scope: rowsScope(links, text => [text.replace(/^(\d+\.\d)% PyPAT$/, '$1%').replace(/^Elo #(\d+)$/, '$1')]) })
  for (const [i, link] of links.entries()) {
    const row = spec.rows[i]
    expect(link.textContent).toContain(row.cityName)
    expect(link.textContent).toContain(row.displayName)
    expect(spec.rowAccent(row)).toBe(teamColor(row.primaryColor))
    expect(spec.rowAccent(row)).toBe(link.style.getPropertyValue('--team'))
    expect(link.textContent).toContain(spec.cols.find(c => c.label === 'Record').text(row))
    const strip = link.querySelector('[aria-label]')
    const form = spec.cols.find(c => c.label === 'Last 5').form(row)
    expect(strip?.getAttribute('aria-label') ?? '').toBe(form.length ? `Last ${form.length} results ${form.join(' ')}` : '')
    for (const label of ['PyPAT', 'Elo Rank']) {
      const col = spec.cols.find(c => c.label === label)
      expect(col.value).toBeTypeOf('function')
      expect(col.z).toBeTruthy()
    }
  }
  const ctx = recordingCanvas()
  const layout = await layoutTable(spec, ctx)
  layout.draw(ctx)
  expect(ctx.log.some(call => call.type === 'rect' && call.color === spec.rowAccent(teams[0]))).toBe(true)
  expect(spec.cols.find(c => c.label === 'Last 5').form(teams[1])).toEqual(['L', 'T'])
})

it('preserves season groups, missing seasons, heat, underlying numbers and changed history sort', async () => {
  const data = [
    { seasonIndex: 4, standings: [teams[1], { ...teams[0], wins: 2, losses: 10, ties: 0, winPct: 0.1667 }] },
    { seasonIndex: 5, standings: teams },
  ]
  const { container } = render(<MemoryRouter><SeasonHistoryTab data={data} /></MemoryRouter>)
  for (const sorted of [false, true]) {
    if (sorted) fireEvent.click(screen.getAllByRole('button', { name: 'PyPAT' })[0])
    const spec = specs.get('Season History')
    await expectExportParity({ surface: 'season-history', container, spec, scope: container.querySelector('table') })
    expect(spec.cols.slice(1).map(c => c.group)).toEqual(['Season 107', 'Season 107', 'Season 107', 'Season 108', 'Season 108', 'Season 108'])
    const trs = [...container.querySelectorAll('tbody tr')]
    for (const [i, tr] of trs.entries()) {
      expect(tr.cells[0].textContent).toBe(spec.rows[i].displayName)
      for (const [j, td] of [...tr.cells].entries()) {
        const col = spec.cols[j]
        if (td.style.backgroundColor) {
          const probe = document.createElement('span')
          probe.style.backgroundColor = col.color(spec.rows[i])
          expect(probe.style.backgroundColor).toBe(td.style.backgroundColor)
        }
        if (/PyPAT|Luck/.test(col.label)) {
          expect(col.value).toBeTypeOf('function')
          expect(col.z).toBeTruthy()
          if (spec.rows[i].teamId === 3) expect(col.value(spec.rows[i])).toBeNull()
        }
      }
    }
    expect(toRows(spec).find(r => r[0] === 'Bills').slice(-3)).toEqual(['10-2-1', '0.71423', '1.215'])
  }
})
