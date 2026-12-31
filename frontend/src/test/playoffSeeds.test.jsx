import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import PlayoffsPage from '../pages/PlayoffsPage'
import * as client from '../api/client'
import { clearLoadCache } from '../utils/useLoad'
import { aiText, buildWorkbook, csvText, toRows } from '../utils/exportTable'
import { expectExportParity, recordingCanvas, semanticExportScope } from './exportParity'
import pictureFixture from './fixtures/playoffs/picture.json'

vi.mock('../api/client')
globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }

const { specs } = vi.hoisted(() => ({ specs: new Map() }))
vi.mock('../components/ExportMenu', () => ({ default: ({ spec }) => { specs.set(spec.name, spec); return null } }))

function Where() {
  return <div data-testid="where">{useLocation().search}</div>
}

function clinchFor(picture, overrides = {}) {
  const teams = picture.conferences.flatMap(c => [...c.seeds, ...c.hunt]).map(row => ({
    team: row.team,
    playoffs: null,
    division: null,
    oneSeed: null,
    seeds: overrides[row.team.abbrName] ?? Array(7).fill(null),
  }))
  return { season: picture.season, rules: 'madden', exhaustive: true, teams }
}

beforeEach(() => {
  vi.resetAllMocks()
  clearLoadCache()
  specs.clear()
  vi.stubGlobal('Image', class { set src(value) { queueMicrotask(() => this.onerror?.()) } })
  client.getSeasons.mockResolvedValue([pictureFixture.season])
  client.getPlayoffPicture.mockResolvedValue(structuredClone(pictureFixture))
  client.getPlayoffClinch.mockResolvedValue(clinchFor(pictureFixture))
})

describe('Playoffs Seeds tab', () => {
  it('places Seeds right after Picture during the regular season and hides it in playoff view with fallback to Picture', async () => {
    const { unmount } = render(<MemoryRouter initialEntries={['/playoffs?tab=picture']}><PlayoffsPage /></MemoryRouter>)
    await screen.findByRole('tab', { name: 'Seeds' })
    const tabs = screen.getAllByRole('tab').map(t => t.textContent)
    expect(tabs).toEqual(['Picture', 'Seeds', 'Probability', 'Leverage', 'What-If'])
    unmount()

    clearLoadCache()
    client.getPlayoffPicture.mockResolvedValue({
      ...structuredClone(pictureFixture),
      throughWeek: 17,
      nextWeek: null,
      gamesPlayed: 272,
      gamesRemaining: 0,
      playoffGames: [],
    })
    render(<MemoryRouter initialEntries={['/playoffs?tab=seeds']}><PlayoffsPage /><Where /></MemoryRouter>)
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('tab=picture'))
    expect(screen.queryByRole('tab', { name: 'Seeds' })).not.toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Picture', selected: true })).toBeInTheDocument()
  })

  it('orders NFC left and AFC right, divisions West-South-North-East, and teams by division rank with team links', async () => {
    const data = structuredClone(pictureFixture)
    const nfc = data.conferences.find(c => c.name === 'NFC')
    const nfcWest = [...nfc.seeds, ...nfc.hunt].filter(r => r.division === 'NFC West')
    nfcWest.forEach((row, i) => { row.divisionRank = nfcWest.length - i })
    const expectedWest = [...nfcWest].sort((a, b) => a.divisionRank - b.divisionRank).map(r => r.team.abbrName)
    client.getPlayoffPicture.mockResolvedValue(data)

    render(<MemoryRouter initialEntries={['/playoffs?tab=seeds']}><PlayoffsPage /></MemoryRouter>)
    const grid = await screen.findByRole('region', { name: 'Elimination grid' })

    const confHeadings = within(grid).getAllByRole('heading', { level: 3 }).map(h => h.textContent)
    expect(confHeadings).toEqual(['NFC', 'AFC'])

    const nfcRegion = within(grid).getByRole('region', { name: 'NFC seeds' })
    const afcRegion = within(grid).getByRole('region', { name: 'AFC seeds' })
    expect(within(nfcRegion).getAllByRole('heading', { level: 4 }).map(h => h.textContent)).toEqual(['West', 'South', 'North', 'East'])
    expect(within(afcRegion).getAllByRole('heading', { level: 4 }).map(h => h.textContent)).toEqual(['West', 'South', 'North', 'East'])

    const westList = within(nfcRegion).getByRole('list', { name: 'NFC West' })
    const westItems = within(westList).getAllByRole('listitem')
    expect(westItems.map(li => within(li).getByRole('link').getAttribute('href'))).toEqual(expectedWest.map(abbr => `/teams/${abbr}?season=105`))
  })

  it('renders possible, out, and clinched-better marks by shape and screen-reader label with a visible key', async () => {
    const sample = ['out', null, null, null, null, 'safe', 'safe']
    const eliminated = Array(7).fill('out')
    const lv = pictureFixture.conferences[0].seeds[0].team.abbrName
    const huntTeam = pictureFixture.conferences[0].hunt[0].team.abbrName
    client.getPlayoffClinch.mockResolvedValue(clinchFor(pictureFixture, { [lv]: sample, [huntTeam]: eliminated }))

    render(<MemoryRouter initialEntries={['/playoffs?tab=seeds']}><PlayoffsPage /></MemoryRouter>)
    const grid = await screen.findByRole('region', { name: 'Elimination grid' })

    const key = within(grid).getByLabelText('Seed key')
    expect(key).toHaveTextContent('Number = Possible')
    expect(key).toHaveTextContent('Out of seed')
    expect(key).toHaveTextContent('Clinched better seed')

    const lvSeeds = within(grid).getByLabelText(`${lv} seeds`)
    expect(within(lvSeeds).getByText('Seed 1: Out')).toBeInTheDocument()
    expect(within(lvSeeds).getByText('Seed 2: Possible')).toBeInTheDocument()
    expect(within(lvSeeds).getByText('Seed 6: Clinched better')).toBeInTheDocument()
    expect(within(lvSeeds).getByText('Seed 7: Clinched better')).toBeInTheDocument()
    expect(lvSeeds.querySelectorAll('svg.text-bad')).toHaveLength(1)
    expect(lvSeeds.querySelectorAll('svg.text-good')).toHaveLength(2)
    expect([...lvSeeds.querySelectorAll('span.text-good')].map(n => n.textContent)).toEqual(['2', '3', '4', '5'])

    const outSeeds = within(grid).getByLabelText(`${huntTeam} seeds`)
    expect(outSeeds.querySelectorAll('svg.text-bad')).toHaveLength(7)
    expect(within(outSeeds).getByText('Seed 7: Out')).toBeInTheDocument()
  })

  it('shows loading and error states with retry when clinch fails', async () => {
    let rejectClinch
    client.getPlayoffClinch.mockImplementationOnce(() => new Promise((_, reject) => { rejectClinch = reject }))
    render(<MemoryRouter initialEntries={['/playoffs?tab=seeds']}><PlayoffsPage /></MemoryRouter>)
    await waitFor(() => expect(client.getPlayoffClinch).toHaveBeenCalled())
    expect(screen.getByText('Loading…')).toBeInTheDocument()

    rejectClinch(new Error('network'))
    expect(await screen.findByText('Could not load playoff seeds.')).toBeInTheDocument()

    client.getPlayoffClinch.mockResolvedValueOnce(clinchFor(pictureFixture))
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('region', { name: 'Elimination grid' })).toBeInTheDocument()
  })

  it('does not show teams as able to reach every seed when seed data is missing', async () => {
    const clinch = clinchFor(pictureFixture)
    delete clinch.teams[0].seeds
    client.getPlayoffClinch.mockResolvedValue(clinch)
    render(<MemoryRouter initialEntries={['/playoffs?tab=seeds']}><PlayoffsPage /></MemoryRouter>)
    await screen.findByText('Seed marks are unavailable right now.')
    expect(screen.queryByRole('region', { name: 'Elimination grid' })).not.toBeInTheDocument()
  })

  it('shows the no-games message without waiting for the seed calculation', async () => {
    client.getPlayoffPicture.mockResolvedValue({ ...structuredClone(pictureFixture), throughWeek: null, gamesPlayed: 0 })
    client.getPlayoffClinch.mockReturnValue(new Promise(() => {}))
    render(<MemoryRouter initialEntries={['/playoffs?tab=seeds']}><PlayoffsPage /></MemoryRouter>)
    await screen.findByText(/No playoff seeds yet/)
  })

  it('exports one row per team with seed words, guide, desktop PNG layout, and passes export parity', async () => {
    const sample = ['out', null, null, null, null, 'safe', 'safe']
    const lv = pictureFixture.conferences[0].seeds[0].team.abbrName
    client.getPlayoffClinch.mockResolvedValue(clinchFor(pictureFixture, { [lv]: sample }))

    render(<MemoryRouter initialEntries={['/playoffs?tab=seeds']}><PlayoffsPage /></MemoryRouter>)
    const grid = await screen.findByRole('region', { name: 'Elimination grid' })

    const spec = specs.get('Playoff seeds')
    expect(spec).toBeDefined()
    expect(spec.rows).toHaveLength(32)
    expect(spec.guide?.length).toBeGreaterThanOrEqual(3)

    const scope = semanticExportScope(grid, text => [text.replace(/^Seed \d+: /, '')])
    await expectExportParity({ surface: 'playoff-seeds', container: document.body, spec, scope })

    const rows = toRows(spec)
    expect(rows[0]).toEqual(['Conference', 'Division', 'Team', 'Abbr', 'Record', 'Seed 1', 'Seed 2', 'Seed 3', 'Seed 4', 'Seed 5', 'Seed 6', 'Seed 7'])
    const lvRow = rows.find(r => r[3] === lv)
    expect(lvRow.slice(5)).toEqual(['Out', 'Possible', 'Possible', 'Possible', 'Possible', 'Clinched better', 'Clinched better'])
    expect(rows[1][0]).toBe('NFC')
    expect(rows[1][1]).toBe('NFC West')
    expect(rows[17][0]).toBe('AFC')
    expect(rows[17][1]).toBe('AFC West')

    const csv = csvText(spec)
    expect(csv).toContain('Clinched better')
    expect(csv).toContain('NFC West')
    const ai = aiText(spec)
    expect(ai).toContain('/playoffs/clinch')
    const wb = buildWorkbook(spec)
    expect(wb.SheetNames).toContain('Notes')

    const ctx = recordingCanvas()
    const panel = await spec.image.draw(ctx, spec.image.width)
    panel.draw(ctx)
    const nfcDraw = ctx.log.find(c => c.type === 'text' && c.text === 'NFC')
    const afcDraw = ctx.log.find(c => c.type === 'text' && c.text === 'AFC')
    expect(nfcDraw.x).toBeLessThan(afcDraw.x)
    const divider = ctx.log.find(c => c.type === 'stroke' && c.path.length === 2 && c.path[0].x === c.path[1].x && c.path[0].x === spec.image.width / 2)
    expect(divider).toBeDefined()
  })
})
