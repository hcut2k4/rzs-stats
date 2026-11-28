import { vi } from 'vitest'
import * as XLSX from 'xlsx'
import { aiText, badgeText, badgeStatusColumn, buildWorkbook, csvText, specCols, toRows } from '../utils/exportTable'
import { drawPanel, imageFrame, layoutContext, layoutTable, IMAGE } from '../utils/tableImage'
import { recordingCanvas } from './exportParity'

const base = { name: 'Example', qualifier: 'Season 108', rows: [{}], cols: [{ label: 'Team', text: () => 'Example' }], api: {} }
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

it('serializes underlying numbers without display rounding and removes floating point artifacts', () => {
  const values = [0.30000000000000004, 0.874123456789, 0.99987, 1.23456789e-15, null, undefined, NaN]
  const spec = { ...base, rows: values, cols: [{ label: 'Probability', text: () => '>99%', value: n => n, z: '0%' }] }
  expect(toRows(spec).slice(1)).toEqual([['0.3'], ['0.874123456789'], ['0.99987'], ['1.23456789e-15'], [''], [''], ['']])
  const sheet = buildWorkbook(spec).Sheets['Season 108']
  expect(sheet.A2).toMatchObject({ t: 'n', v: 0.3, z: '0%' })
  expect(sheet.A3.v).toBe(0.874123456789)
  expect(aiText(spec)).toContain('values are fractions, 0.5 = 50%')
  expect(aiText(spec)).toContain(csvText(spec))
  expect(csvText({ ...spec, cols: [{ ...spec.cols[0], z: undefined }] })).toBe('Probability\n>99%\n>99%\n>99%\n>99%\n\n\n')
  expect(csvText({ ...base, cols: [{ label: 'Signed', text: () => '+.2e-10' }] }, { spreadsheetSafe: true })).toBe('Signed\n+.2e-10')
})

it('carries context and notes in Notes and AI while leaving CSV unchanged and deduplicating AI prose', () => {
  const spec = { ...base, context: [{ kind: 'summary', text: 'Two simulations.' }, { kind: 'legend', items: [{ label: 'High' }, { label: 'Low' }] }, { kind: 'footnote', text: 'A caveat.' }], notes: ['A caveat.', 'Reading detail.'] }
  expect(csvText(spec)).toBe(csvText(base))
  expect(XLSX.utils.sheet_to_json(buildWorkbook(spec).Sheets.Notes, { header: 1 })).toEqual([['summary', 'Two simulations.'], ['legend', 'High; Low'], ['footnote', 'A caveat.'], ['Reading notes', 'Reading detail.']])
  const ai = aiText(spec)
  for (const heading of ['Summary', 'Legend', 'Footnotes', 'Reading notes']) expect(ai).toContain(`## ${heading}`)
  expect(ai.match(/A caveat\./g)).toHaveLength(1)
  expect(buildWorkbook(base).SheetNames).toEqual(['Season 108'])
})

it('serializes badges and preserves all presentation hooks through specCols', () => {
  const badges = () => [{ kind: 'mark', text: 'Clinched playoffs', goal: 'playoffs', state: 'clinched' }, { kind: 'chip', text: 'SIM', tone: 'muted' }, { kind: 'arrow', dir: 'up', text: '2' }, { kind: 'arrow', dir: 'down', text: '1' }]
  expect(badges().map(badgeText)).toEqual(['Clinched playoffs', 'SIM', '▲2', '▼1'])
  const col = badgeStatusColumn({ label: 'Status', desc: 'Row status', badges })
  expect(col.imageHidden).toBe(true)
  expect(col.text({}, 0)).toBe('Clinched playoffs, SIM, ▲2, ▼1')
  const hooks = { badges, logos: () => ['BUF'], tone: () => 'good', weight: () => 'bold', stack: () => [] }
  expect(specCols([{ label: 'X', ...hooks }])[0]).toMatchObject(hooks)
})

it('measures and draws mark, chip and directional badges with their colors', async () => {
  vi.stubGlobal('Path2D', class { constructor(d) { this.d = d } })
  const ctx = recordingCanvas()
  const badges = () => [{ kind: 'mark', goal: 'playoffs', state: 'clinched' }, { kind: 'chip', text: 'SIM', tone: 'accent' }, { kind: 'arrow', dir: 'up', text: '2' }, { kind: 'arrow', dir: 'down', text: '1', tone: 'muted' }]
  const table = { ...base, cols: [{ ...base.cols[0], text: () => 'A'.repeat(50) }] }
  const plain = await layoutTable(table, ctx)
  const layout = await layoutTable({ ...table, cols: [{ ...table.cols[0], badges }] }, ctx)
  expect(layout.width).toBeGreaterThan(plain.width)
  layout.draw(ctx)
  expect(ctx.log.some(call => call.type === 'mark')).toBe(true)
  expect(ctx.log).toEqual(expect.arrayContaining([expect.objectContaining({ text: 'SIM', color: IMAGE.accent, font: '11px sans-serif' }), expect.objectContaining({ text: '▲2', color: IMAGE.good }), expect.objectContaining({ text: '▼1', color: IMAGE.muted })]))
})

it('draws multiple loaded logos and honors tone and normal or bold weight', async () => {
  const images = []
  vi.stubGlobal('Image', class { constructor() { images.push(this) } })
  const ctx = recordingCanvas()
  const pending = layoutTable({ ...base, cols: [{ ...base.cols[0], logos: () => ['MULTI1', 'MULTI2'], tone: () => 'bad', weight: () => 'bold' }, { label: 'Normal', text: () => 'Normal cell', weight: () => 'normal', tone: () => 'accent' }] }, ctx)
  images.forEach(image => image.onload())
  const table = await pending
  table.draw(ctx)
  expect(ctx.log.filter(call => call.type === 'logo')).toHaveLength(2)
  expect(ctx.log).toContainEqual(expect.objectContaining({ text: 'Example', color: IMAGE.bad, font: 'bold 12px sans-serif' }))
  expect(ctx.log).toContainEqual(expect.objectContaining({ text: 'Normal cell', color: IMAGE.accent, font: '12px sans-serif' }))
})

it('draws stacks with proportional widths, optional text and empty cells', async () => {
  const ctx = recordingCanvas()
  const parts = [{ value: 0.25, color: '#123456' }, { value: 0.75, color: '#654321' }]
  parts.text = false
  const table = await layoutTable({ ...base, cols: [{ label: 'Stack', text: () => 'hidden', stack: () => parts, barWidth: 100 }, { label: 'Empty', stack: () => [] }] }, ctx)
  table.draw(ctx)
  expect(ctx.log).toContainEqual(expect.objectContaining({ type: 'rect', color: '#123456', width: 25 }))
  expect(ctx.log).toContainEqual(expect.objectContaining({ type: 'rect', color: '#654321', width: 75 }))
  expect(ctx.log.some(call => call.text === 'hidden' || call.text === '—')).toBe(false)
  parts.text = true
  ;(await layoutTable({ ...base, cols: [{ label: 'Stack', text: () => 'shown', stack: () => parts }] }, ctx)).draw(ctx)
  expect(ctx.log.some(call => call.text === 'shown')).toBe(true)
})

it('wraps summary, mixed legend and footnote blocks within the supplied width and includes their heights', async () => {
  vi.stubGlobal('Path2D', class { constructor(d) { this.d = d } })
  const ctx = recordingCanvas()
  const blocks = [{ kind: 'summary', text: 'A long summary with enough words to wrap into several lines.' }, { kind: 'legend', items: [{ label: 'Mark', mark: { goal: 'playoffs', state: 'clinched' } }, { label: 'Shade', swatch: '#123456' }, { label: 'Solid', line: 'solid', color: '#abcdef' }, { label: 'Dashed', line: 'dashed' }, { label: 'Text only long legend label wraps over lines' }] }, { kind: 'footnote', text: 'A footnote with enough words to wrap below the table.' }]
  const layout = layoutContext(ctx, blocks, 160)
  expect(layout.above.height).toBeGreaterThan(60)
  expect(layout.below.height).toBeGreaterThan(22)
  const dash = vi.spyOn(ctx, 'setLineDash')
  layout.above.draw(ctx)
  layout.below.draw(ctx)
  expect(dash).toHaveBeenCalledWith([4, 3])
  expect(ctx.log.some(call => call.type === 'mark')).toBe(true)
  expect(ctx.log.some(call => call.color === '#123456' && call.width === 12)).toBe(true)
  expect(ctx.log.filter(call => call.type === 'text').every(call => call.x + ctx.measureText(call.text).width <= 150)).toBe(true)
  const plain = await layoutTable(base, ctx)
  const table = await layoutTable({ ...base, context: blocks }, ctx)
  const context = layoutContext(ctx, blocks, table.width)
  expect(table.height).toBe(plain.height + context.above.height + context.below.height)
})

it('includes the same context layout in custom panels and shared chart frames', async () => {
  const ctx = recordingCanvas()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx)
  const spec = { ...base, context: [{ kind: 'summary', text: 'Above panel' }, { kind: 'footnote', text: 'Below panel' }], image: { width: 180, draw: async () => ({ height: 40, draw: ctx => ctx.fillText('Panel content', 10, 10) }) } }
  const context = layoutContext(ctx, spec.context, 180)
  const canvas = await drawPanel(spec)
  expect(canvas.height).toBe((54 + 40 + 26 + context.above.height + context.below.height) * 2)
  expect(ctx.log.filter(call => call.type === 'text').map(call => call.text)).toEqual(expect.arrayContaining(['Above panel', 'Below panel', 'Panel content']))
  const frame = imageFrame(spec, 180, 40)
  expect(frame.top).toBe(54 + context.above.height)
  expect(frame.finish().height).toBe(canvas.height)
})

it('draws each text once in panels and tables: no summary already in the qualifier, no blocks the panel draws itself', async () => {
  const ctx = recordingCanvas()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx)
  const context = [{ kind: 'summary', text: 'Repeated sentence.' }, { kind: 'summary', text: 'Different sentence.' }, { kind: 'legend', imageHidden: true, text: 'Drawn by panel' }, { kind: 'footnote', text: 'Footnote text' }]
  const drawnText = () => ctx.log.filter(call => call.type === 'text').map(call => call.text).join(' ')
  await drawPanel({ ...base, qualifier: 'Season 108. Repeated sentence.', context, image: { width: 180, draw: async () => ({ height: 40, draw: ctx => ctx.fillText('Panel content', 10, 10) }) } })
  expect(drawnText().match(/Repeated/g)).toHaveLength(1)
  expect(drawnText()).toContain('Different sentence.')
  expect(drawnText()).toContain('Footnote text')
  expect(drawnText()).not.toContain('Drawn by panel')
  ctx.log.length = 0
  await layoutTable({ ...base, qualifier: 'Season 108. Repeated sentence.', context }, ctx).then(table => table.draw(ctx))
  expect(drawnText()).not.toContain('Repeated')
  expect(drawnText()).not.toContain('Drawn by panel')
  expect(aiText({ ...base, context })).toContain('Drawn by panel')
})

it.each([null, undefined, false, ''])('formats mixed-unit cells per row and keeps rows with format %s as text', format => {
  const spec = { ...base, rows: [{ n: 2.12567, text: '2.13' }, { n: .7, text: '70.0%' }, { n: 12, text: 'Twelve' }], cols: [{ label: 'Value', desc: 'Mixed units.', value: r => r.n, text: r => r.text, z: (r, i) => ['0.00', '0.0%', format][i] }] }
  expect(toRows(spec)).toEqual([['Value'], ['2.12567'], ['0.7'], ['Twelve']])
  const sheet = buildWorkbook(spec).Sheets['Season 108']
  expect(sheet.A2).toMatchObject({ t: 'n', v: 2.12567, z: '0.00' })
  expect(sheet.A3).toMatchObject({ t: 'n', v: .7, z: '0.0%' })
  expect(sheet.A4).toMatchObject({ t: 's', v: 'Twelve' })
  expect(XLSX.utils.format_cell(sheet.A2)).toBe('2.13')
  expect(XLSX.utils.format_cell(sheet.A3)).toBe('70.0%')
  expect(aiText(spec)).toContain('values are fractions, 0.5 = 50%')
  expect(csvText(spec)).toBe('Value\n2.12567\n0.7\nTwelve')
})
