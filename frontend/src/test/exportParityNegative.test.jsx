import { vi } from 'vitest'
import { render, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import StandingsPage from '../pages/StandingsPage'
import * as client from '../api/client'
import { clearLoadCache } from '../utils/useLoad'
import { expectExportParity } from './exportParity'

vi.mock('../api/client')
const { captured } = vi.hoisted(() => ({ captured: [] }))
vi.mock('../components/ExportMenu', () => ({ default: ({ spec }) => { captured.push(spec); return null } }))
let spec, container, scope
beforeEach(async () => {
  clearLoadCache()
  captured.length = 0
  client.getSeasons.mockResolvedValue([5])
  client.getAvailableWeeks.mockResolvedValue([])
  client.getStandings.mockResolvedValue([{ teamId: 1, cityName: 'New England', displayName: 'Patriots', wins: 10, losses: 4, ties: 0, gamesPlayed: 14, winPct: 0.714, pythagoreanPat: 0.681, winDiff: 0.8, pointsFor: 392, pointsAgainst: 280 }])
  client.getPlayoffClinch.mockResolvedValue({ teams: [{ team: { teamId: 1 }, playoffs: 'clinched' }] })
  ;({ container } = render(<MemoryRouter><StandingsPage /></MemoryRouter>))
  await waitFor(() => expect(captured.at(-1)?.cols.some(col => col.badges)).toBe(true))
  scope = container.querySelector('table').parentElement.parentElement
  const footnote = document.createElement('p')
  footnote.textContent = 'Fixture caveat for the exported table.'
  scope.appendChild(footnote)
  const legend = document.createElement('ul')
  legend.innerHTML = '<li>Playoffs</li>'
  scope.appendChild(legend)
  spec = { ...captured.at(-1), context: [...captured.at(-1).context, ...[...scope.querySelectorAll('p')].map(node => ({ kind: 'footnote', text: node.textContent }))] }
  await expectExportParity({ surface: 'negative-fixture', container, scope, spec })
})

const check = changed => expectExportParity({ surface: 'negative-fixture', container, scope, spec: changed })
it('rejects a missing badge', () => {
  expect(() => check({ ...spec, cols: spec.cols.map(col => ({ ...col, badges: undefined })) })).toThrow(/badge/)
})
it('rejects a missing status column', () => {
  expect(() => check({ ...spec, cols: spec.cols.filter(col => col.label !== 'Clinch status') })).toThrow(/Clinched playoffs/)
})
it('rejects a missing team column', () => {
  expect(() => check({ ...spec, cols: spec.cols.filter(col => col.label !== 'Team') })).toThrow(/Patriots/)
})
it('rejects a missing legend', () => {
  expect(() => check({ ...spec, context: spec.context.filter(block => block.kind !== 'legend') })).toThrow(/Playoffs/)
})
it('rejects a missing footnote', () => {
  expect(() => check({ ...spec, context: spec.context.filter(block => block.kind !== 'footnote') })).toThrow(/caveat/)
})
it('rejects missing heat colors', () => {
  expect(() => check({ ...spec, cols: spec.cols.map(col => ({ ...col, color: undefined })) })).toThrow(/color hook/)
})
it('rejects a changed number', () => {
  expect(() => check({ ...spec, cols: spec.cols.map(col => col.label === 'PyPAT' ? { ...col, value: () => 0.2 } : col) })).toThrow(/68.1%/)
})
it('requires a reason for an ignored token', () => {
  expect(() => expectExportParity({ surface: 'negative-fixture', container, scope, spec, ignore: [{ pattern: /anything/ }] })).toThrow(/reason/)
})

it('compares quoted footnotes to workbook cell values without JSON escaping', async () => {
  const footnote = document.createElement('p')
  footnote.textContent = 'Widen "Compare with" to compare further back.'
  scope.append(footnote)
  const quoted = { ...spec, context: [...spec.context, { kind: 'footnote', text: footnote.textContent }] }
  await check(quoted)
  expect(() => check(spec)).toThrow(/Compare with/)
})

it('requires a string surface identifier', () => {
  expect(() => expectExportParity({ container, scope, spec })).toThrow(/surface string/)
  expect(() => expectExportParity({ surface: 123, container, scope, spec })).toThrow(/surface string/)
})

it('rejects a numeric row whose format function returns no format', () => {
  expect(() => check({ ...spec, cols: spec.cols.map(col => col.label === 'PyPAT' ? { ...col, z: () => null } : col) })).toThrow(/numeric column value \+ z/)
})

it('rejects an export whose rows have no rendered counterpart unless the opt-out has a reason', () => {
  const empty = document.createElement('div')
  expect(() => expectExportParity({ surface: 'negative-fixture', container, scope: empty, spec })).toThrow(/no rendered rows/)
  expect(() => expectExportParity({ surface: 'negative-fixture', container, scope: empty, spec, rowless: ' ' })).toThrow(/rowless requires a reason/)
})

it('rejects an export with more or fewer rows than the page renders', () => {
  expect(() => check({ ...spec, rows: spec.rows.slice(0, -1) })).toThrow(/rendered \d+ rows but the export has/)
  expect(() => expectExportParity({ surface: 'negative-fixture', container, scope, spec: { ...spec, rows: [...spec.rows, spec.rows[0]] }, partial: ' ' })).toThrow(/partial requires a reason/)
})
