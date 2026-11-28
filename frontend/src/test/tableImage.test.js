import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { IMAGE, chooseScale } from '../utils/tableImage'
let copyImage, copyChartImage

let ctx, calls, canvases, downloads, write, png
const spec = () => ({
  name: 'Standings', qualifier: 'Season 108',
  rows: [{ team: 'Eagles', wins: '11', rating: '72.6%' }],
  cols: [
    { label: 'Team', text: row => row.team },
    { label: 'Wins', text: row => row.wins },
    { label: 'Rating', text: row => row.rating, value: row => row.rating },
  ],
})

beforeEach(async () => {
  vi.resetModules()
  ;({ copyImage } = await import('../utils/tableImage'))
  ;({ copyChartImage } = await import('../utils/chartImage'))
  vi.useFakeTimers()
  calls = []
  canvases = []
  downloads = []
  png = new Blob(['png'], { type: 'image/png' })
  let offset = [0, 0]
  const stack = []
  ctx = {
    save() { stack.push([...offset]) },
    restore() { offset = stack.pop() ?? [0, 0] },
    translate(x, y) { offset = [offset[0] + x, offset[1] + y] },
    roundRect: vi.fn(), clip: vi.fn(), beginPath: vi.fn(), arc: vi.fn(), fill: vi.fn(), strokeRect: vi.fn(),
    moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(), setLineDash: vi.fn(), closePath: vi.fn(),
    createLinearGradient: () => ({ addColorStop: vi.fn() }),
    textAlign: 'left',
    measureText: vi.fn(text => ({ width: text.length * 7 })),
    scale: vi.fn(),
    set fillStyle(value) {
      this.style = value
      calls.push({ type: 'fillStyle', value })
    },
    fillRect(...args) { args[0] += offset[0]; args[1] += offset[1]; calls.push({ type: 'fillRect', args, style: this.style }) },
    fillText(...args) { args[1] += offset[0]; args[2] += offset[1]; calls.push({ type: 'fillText', args, style: this.style, align: this.textAlign, font: this.font }) },
  }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function () {
    canvases.push(this)
    return ctx
  })
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(callback => callback(png))
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () { downloads.push(this) })
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = vi.fn(() => 'blob:table-image')
    static revokeObjectURL = vi.fn()
  })
  write = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal('navigator', { userAgent: 'jsdom', clipboard: { write } })
  vi.stubGlobal('ClipboardItem', class {
    constructor(data) { this.data = data }
  })
})

afterEach(() => {
  vi.runOnlyPendingTimers()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('chooseScale', () => {
  it('uses double resolution up to the area boundary', () => {
    expect(chooseScale(400, 300)).toBe(2)
    expect(chooseScale(2000, 2000)).toBe(2)
  })
  it('uses single resolution beyond the double-resolution area boundary', () => {
    expect(chooseScale(2000, 2001)).toBe(1)
    expect(chooseScale(4000, 4000)).toBe(1)
  })
  it('rejects area beyond the budget at both resolutions', () => {
    expect(chooseScale(4000, 4001)).toBeNull()
  })
  it('checks the side limit for both dimensions at both resolutions', () => {
    expect(chooseScale(8192, 10)).toBe(2)
    expect(chooseScale(8193, 10)).toBe(1)
    expect(chooseScale(10, 8193)).toBe(1)
    expect(chooseScale(16384, 10)).toBe(1)
    expect(chooseScale(16385, 10)).toBeNull()
    expect(chooseScale(10, 16385)).toBeNull()
  })
  it('budgets rounded device dimensions', () => {
    expect(chooseScale(2000.1, 2000)).toBe(1)
  })
})

describe('copyImage', () => {
  it('writes the PNG promise synchronously before encoding finishes', async () => {
    let finish
    HTMLCanvasElement.prototype.toBlob.mockImplementation(callback => { finish = callback })
    const result = copyImage(spec())
    expect(write).toHaveBeenCalledTimes(1)
    const [item] = write.mock.calls[0][0]
    expect(item).toBeInstanceOf(window.ClipboardItem)
    expect(Object.keys(item.data)).toEqual(['image/png'])
    expect(item.data['image/png']).toBeInstanceOf(Promise)
    await vi.waitFor(() => expect(HTMLCanvasElement.prototype.toBlob).toHaveBeenCalledWith(expect.any(Function), 'image/png'))
    finish(png)
    await expect(item.data['image/png']).resolves.toBe(png)
    await expect(result).resolves.toBe('copied')
    expect(downloads).toHaveLength(0)
  })
  it.each(['item', 'write'])('downloads a PNG when clipboard %s support is missing', async missing => {
    if (missing === 'item') vi.stubGlobal('ClipboardItem', undefined)
    else navigator.clipboard.write = undefined
    await expect(copyImage(spec())).resolves.toBe('downloaded')
    expect(write).not.toHaveBeenCalled()
    expect(downloads).toHaveLength(1)
    expect(downloads[0].download).toBe('standings-season-108.png')
    expect(URL.createObjectURL).toHaveBeenCalledWith(png)
  })
  it('downloads the same encoded PNG when clipboard writing rejects', async () => {
    write.mockRejectedValue(new Error('permission denied'))
    await expect(copyImage(spec())).resolves.toBe('downloaded')
    expect(write).toHaveBeenCalledTimes(1)
    expect(downloads[0].download).toMatch(/\.png$/)
    expect(URL.createObjectURL).toHaveBeenCalledWith(png)
    expect(HTMLCanvasElement.prototype.toBlob).toHaveBeenCalledTimes(1)
  })
  it('rejects oversized tables before assigning canvas dimensions', async () => {
    const widthSetter = vi.spyOn(HTMLCanvasElement.prototype, 'width', 'set')
    const heightSetter = vi.spyOn(HTMLCanvasElement.prototype, 'height', 'set')
    const large = { ...spec(), rows: Array.from({ length: 2000 }, () => ({})), cols: Array.from({ length: 30 }, () => ({ label: 'Metric', text: () => '12345' })) }
    await expect(copyImage(large)).resolves.toBe('toobig')
    expect(write).toHaveBeenCalledTimes(1)
    expect(widthSetter).not.toHaveBeenCalled()
    expect(heightSetter).not.toHaveBeenCalled()
    expect(HTMLCanvasElement.prototype.toBlob).not.toHaveBeenCalled()
  })
  it('renders every row at single resolution when double resolution exceeds the budget', async () => {
    const table = spec()
    table.rows = Array.from({ length: 400 }, () => table.rows[0])
    await expect(copyImage(table)).resolves.toBe('copied')
    expect(ctx.scale).toHaveBeenCalledWith(1, 1)
    expect(canvases[0].width * canvases[0].height).toBeLessThanOrEqual(16_000_000)
    expect(calls.filter(call => call.type === 'fillText' && call.args[0] === 'Eagles')).toHaveLength(400)
  })
  it('reports failed encoding when toBlob yields null', async () => {
    HTMLCanvasElement.prototype.toBlob.mockImplementation(callback => callback(null))
    await expect(copyImage(spec())).resolves.toBe('failed')
    expect(downloads).toHaveLength(0)
  })
  it.each(['context', 'allocation', 'drawing', 'encoding'])('reports a %s failure as failed', async failure => {
    if (failure === 'context') HTMLCanvasElement.prototype.getContext.mockReturnValue(null)
    if (failure === 'allocation') vi.spyOn(HTMLCanvasElement.prototype, 'width', 'set').mockImplementation(() => { throw new Error('allocation') })
    if (failure === 'drawing') ctx.fillRect = () => { throw new Error('drawing') }
    if (failure === 'encoding') HTMLCanvasElement.prototype.toBlob.mockImplementation(() => { throw new Error('encoding') })
    await expect(copyImage(spec())).resolves.toBe('failed')
    expect(downloads).toHaveLength(0)
  })
  it('composites unmodified heat tints over the row background before drawing text', async () => {
    const table = spec()
    table.rows.push(table.rows[0])
    const color = 'rgb(22 163 74 / 0.31)'
    table.cols[2].color = () => color
    await copyImage(table)
    for (const y of [80, 104]) {
      const index = calls.findIndex(call => call.type === 'fillRect' && call.style === color && call.args[1] === y)
      expect(index).toBeGreaterThan(0)
      expect(calls[index - 1]).toEqual({ type: 'fillStyle', value: color })
      expect(calls[index].args).toEqual([110, y, 62, 24])
      expect(calls.slice(0, index)).toContainEqual({ type: 'fillRect', args: [0, y, canvases[0].width / 2, 24], style: y === 80 ? '#ffffff' : 'rgb(245 247 250)' })
      expect(calls.slice(index + 1)).toContainEqual(expect.objectContaining({ type: 'fillText', args: ['72.6%', 162, y + 12], style: '#0f172a' }))
    }
  })
  it('adds a centered band merging only adjacent columns with the same group', async () => {
    const table = spec()
    table.cols[1].group = 'Stats'
    table.cols[2].group = 'Stats'
    table.cols.push({ label: 'Other', group: 'Other', text: () => '0' })
    table.cols.push({ label: 'Again', group: 'Stats', text: () => '0' })
    await copyImage(table)
    const bands = calls.filter(call => call.type === 'fillText' && call.args[2] === 67)
    expect(bands.map(call => call.args[0])).toEqual(['', 'Stats', 'Other', 'Stats'])
    expect(bands.every(call => call.align === 'center')).toBe(true)
    expect(bands[1].args[1]).toBe(62 + (48 + 62) / 2)
    expect(calls).toContainEqual(expect.objectContaining({ type: 'fillText', args: ['Team', 10, 93] }))
  })
  it('omits the band without groups and honors default and explicit alignment', async () => {
    const table = spec()
    table.cols.push({ label: 'Explicit', align: 'left', text: () => 'text' })
    table.cols[0].align = 'right'
    await copyImage(table)
    expect(calls.filter(call => call.type === 'fillText' && call.align === 'center')).toHaveLength(0)
    const cells = calls.filter(call => call.type === 'fillText' && call.args[2] === 92)
    expect(cells.map(call => call.align)).toEqual(['right', 'left', 'right', 'left'])
    expect(canvases[0].height).toBe((54 + 26 + 24 + 26) * 2)
  })
  it.each(['loaded', 'failed', 'drawing failed'])('draws a logo or falls back without a gap when %s', async state => {
    const images = []
    vi.stubGlobal('Image', class { constructor() { images.push(this) } })
    ctx.drawImage = vi.fn(() => { if (state === 'drawing failed') throw new Error('decode') })
    const table = spec()
    table.cols[0].logo = () => 'PHI'
    const result = copyImage(table)
    expect(write).toHaveBeenCalledTimes(1)
    expect(HTMLCanvasElement.prototype.toBlob).not.toHaveBeenCalled()
    expect(images[0].crossOrigin).toBe('anonymous')
    if (state === 'failed') images[0].onerror()
    else images[0].onload()
    await expect(result).resolves.toBe('copied')
    expect(ctx.drawImage).toHaveBeenCalledTimes(state === 'failed' ? 0 : 1)
    expect(calls).toContainEqual(expect.objectContaining({ type: 'fillText', args: ['Eagles', state === 'loaded' ? 36 : 10, 92] }))
    await copyImage(table)
    expect(images).toHaveLength(1)
  })
  it('draws centered bars growing toward each favored side with formatted numbers', async () => {
    const table = spec()
    table.rows = [{ edge: 0.04983821822268974 }, { edge: -0.5 }]
    table.cols = [{ label: 'Edge', text: r => r.edge.toFixed(2), value: r => r.edge, align: 'center', bar: r => ({ value: r.edge, max: 1, color: 'orange' }) }]
    await copyImage(table)
    const bars = calls.filter(c => c.type === 'fillRect' && c.style === 'orange')
    expect(bars[0].args).toEqual([80, 86, table.rows[0].edge * 70, 12])
    expect(bars[1].args).toEqual([45, 110, 35, 12])
    expect(calls).toContainEqual(expect.objectContaining({ type: 'fillText', args: ['0.05', 80, 92], align: 'center' }))
  })
  it('keeps missing values tidy and applies PNG-only columns without changing the spec', async () => {
    const table = spec()
    table.cols = [
      { label: 'Raw', image: { label: 'Display' }, text: () => NaN },
      { label: 'Hidden', text: () => 'secret', imageHidden: true },
      { label: 'Missing', value: () => null, text: () => 'null' },
    ]
    await copyImage(table)
    const texts = calls.filter(c => c.type === 'fillText').map(c => c.args[0])
    expect(texts).toContain('Display')
    expect(texts.filter(t => t === '—')).toHaveLength(2)
    expect(texts).not.toContain('secret')
    expect(table.cols[0].label).toBe('Raw')
  })
  it('aligns headers and rows by column type regardless of position', async () => {
    const table = spec()
    table.cols = [
      { label: 'Number', value: () => 1, text: () => '1' },
      { label: 'Away', text: () => 'PHI' },
      { label: 'Home', text: () => 'DAL' },
      { label: 'Center', align: 'center', text: () => 'x' },
    ]
    await copyImage(table)
    for (const y of [67, 92]) {
      expect(calls.filter(c => c.type === 'fillText' && c.args[2] === y).map(c => c.align)).toEqual(['right', 'left', 'left', 'center'])
    }
  })
  it('wraps a long qualifier above the group band without widening the table', async () => {
    const table = spec()
    table.qualifier = 'sorted by win probability ascending · '.repeat(20).trim()
    table.cols[1].group = 'A longer group heading than its cells'
    await copyImage(table)
    expect(canvases[0].width / 2).toBeLessThan(1000)
    const band = calls.find(c => c.type === 'fillText' && c.args[0] === table.cols[1].group)
    const qualifier = calls.filter(c => c.type === 'fillText' && c.args[1] === 10 && c.args[2] >= 40 && c.args[2] < band.args[2])
    expect(qualifier.length).toBeGreaterThan(1)
    expect(qualifier.every(c => c.args[2] < band.args[2] - 13)).toBe(true)
  })
  it('measures every value and draws the title, qualifier, host and date on a light ground', async () => {
    const table = spec()
    table.rows.push({ team: 'A much longer team', wins: '0', rating: '—' })
    await copyImage(table)
    for (const col of table.cols) {
      expect(ctx.measureText).toHaveBeenCalledWith(col.label)
      for (const [i, row] of table.rows.entries()) expect(ctx.measureText).toHaveBeenCalledWith(col.text(row, i))
    }
    expect(calls[1]).toEqual({ type: 'fillRect', args: [0, 0, canvases[0].width / 2, canvases[0].height / 2], style: '#ffffff' })
    const texts = calls.filter(call => call.type === 'fillText').map(call => call.args[0])
    expect(texts).toContain('RZS Stats — Standings')
    expect(texts).toContain('Season 108')
    expect(texts).toContain(`${window.location.host} · ${new Date().toISOString().slice(0, 10)}`)
    expect(texts).toContain('—')
  })
})

const chartSpec = () => ({
  name: 'Efficiency Overview chart', qualifier: 'Season 108',
  points: [{ x: 3, y: 1, abbr: 'PHI' }, { x: 1, y: 3, abbr: 'DAL' }],
  league: 2,
  xScale: { domain: [0.5, 3.5], ticks: [0.5, 1, 1.5, 2, 2.5, 3, 3.5] },
  yScale: { domain: [0.5, 3.5], ticks: [0.5, 1, 1.5, 2, 2.5, 3, 3.5] },
})

describe('chart PNG export', () => {
  let images
  beforeEach(() => {
    images = []
    vi.stubGlobal('Image', class {
      constructor() { images.push(this) }
    })
    for (const method of ['beginPath', 'moveTo', 'lineTo', 'stroke', 'setLineDash', 'save', 'translate', 'rotate', 'restore', 'drawImage']) ctx[method] = vi.fn()
  })
  const load = () => images.forEach(image => image.onload())

  it('writes a PNG promise before any logo loads and draws the complete light chart', async () => {
    const result = copyChartImage(chartSpec())
    expect(write).toHaveBeenCalledTimes(1)
    const promise = write.mock.calls[0][0][0].data['image/png']
    expect(promise).toBeInstanceOf(Promise)
    expect(HTMLCanvasElement.prototype.toBlob).not.toHaveBeenCalled()
    expect(images.map(image => image.crossOrigin)).toEqual(['anonymous', 'anonymous'])
    expect(images[0].src).toBe('https://a.espncdn.com/i/teamlogos/nfl/500/phi.png')
    load()
    await expect(result).resolves.toBe('copied')
    await expect(promise).resolves.toBe(png)
    expect(ctx.drawImage).toHaveBeenCalledTimes(2)
    const first = ctx.drawImage.mock.calls[0]
    const second = ctx.drawImage.mock.calls[1]
    expect(first[1]).toBeGreaterThan(second[1])
    expect(first[2]).toBeLessThan(second[2])
    const texts = calls.filter(call => call.type === 'fillText').map(call => call.args[0])
    expect(texts).toEqual(expect.arrayContaining([
      'RZS Stats — Efficiency Overview chart', 'Season 108',
      `${window.location.host} · ${new Date().toISOString().slice(0, 10)}`,
      'Offense points per drive → better', 'Defense points allowed per drive → better',
      'Good offense', 'Bad offense', 'Good defense', 'Bad defense',
      '0.5', '1.0', '1.5', '2.0', '2.5', '3.0', '3.5',
    ]))
    expect(calls).toContainEqual({ type: 'fillRect', args: [0, 0, 900, 720], style: '#ffffff' })
    expect(ctx.setLineDash).toHaveBeenCalledWith([2, 4])
    expect(ctx.setLineDash).toHaveBeenCalledWith([4, 4])
    expect(ctx.stroke).toHaveBeenCalledTimes(18)
    expect(downloads).toHaveLength(0)
  })

  it.each(['unsupported', 'denied'])('downloads a distinctly named chart when clipboard is %s', async failure => {
    if (failure === 'unsupported') vi.stubGlobal('ClipboardItem', undefined)
    else write.mockRejectedValue(new Error('denied'))
    const result = copyChartImage(chartSpec())
    load()
    await expect(result).resolves.toBe('downloaded')
    expect(downloads[0].download).toBe('efficiency-overview-chart-season-108.png')
    expect(URL.createObjectURL).toHaveBeenCalledWith(png)
  })

  it('draws an abbreviation at the point when a logo fails', async () => {
    const result = copyChartImage(chartSpec())
    images[0].onerror()
    images[1].onload()
    await expect(result).resolves.toBe('copied')
    expect(ctx.drawImage).toHaveBeenCalledTimes(1)
    expect(calls).toContainEqual(expect.objectContaining({ type: 'fillText', args: ['PHI', 80 + 2.5 / 3 * 790, 70 + 0.5 / 3 * 570] }))
  })

  it('uses abbreviations after three seconds for logos that never load', async () => {
    const result = copyChartImage(chartSpec())
    await vi.advanceTimersByTimeAsync(3000)
    await expect(result).resolves.toBe('copied')
    expect(ctx.drawImage).not.toHaveBeenCalled()
    expect(calls.filter(call => call.type === 'fillText').map(call => call.args[0])).toEqual(expect.arrayContaining(['PHI', 'DAL']))
  })

  it('rejects an oversized chart before allocating dimensions or loading logos', async () => {
    const widthSetter = vi.spyOn(HTMLCanvasElement.prototype, 'width', 'set')
    const heightSetter = vi.spyOn(HTMLCanvasElement.prototype, 'height', 'set')
    await expect(copyChartImage({ ...chartSpec(), qualifier: 'x'.repeat(20000) })).resolves.toBe('toobig')
    expect(widthSetter).not.toHaveBeenCalled()
    expect(heightSetter).not.toHaveBeenCalled()
    expect(images).toHaveLength(0)
    expect(downloads).toHaveLength(0)
  })

  it.each(['null', 'tainted'])('reports %s encoding as failed without throwing', async failure => {
    HTMLCanvasElement.prototype.toBlob.mockImplementation(callback => {
      if (failure === 'tainted') throw new DOMException('Tainted canvas', 'SecurityError')
      callback(null)
    })
    const result = copyChartImage(chartSpec())
    load()
    await expect(result).resolves.toBe('failed')
    expect(downloads).toHaveLength(0)
  })
})

it('draws percentile bubbles, chance bars, outlook pills, form blocks and stat tiles', async () => {
  const table = spec()
  table.tiles = [{ label: 'Projected', value: '12-5' }]
  table.cols = [
    { label: 'Percentile', text: () => '75', meter: () => 75 },
    { label: 'Win chance', text: () => '60%', chance: () => 0.6 },
    { label: 'Outlook', text: () => 'Lean win', pill: () => true },
    { label: 'Last 5', text: () => 'WLT', form: () => ['W', 'L', 'T'] },
  ]
  await expect(copyImage(table)).resolves.toBe('copied')
  const texts = calls.filter(c => c.type === 'fillText').map(c => c.args[0])
  expect(texts).toEqual(expect.arrayContaining(['75', '60%', 'Lean win', 'W', 'L', 'T', 'Projected', '12-5']))
  expect(ctx.arc).toHaveBeenCalledTimes(1)
  expect(ctx.strokeRect).toHaveBeenCalledTimes(1)
  expect(calls.some(c => c.type === 'fillRect' && c.style === '#16a34a')).toBe(true)
})

it('honors a panel width of 390 and uses the shared frame', async () => {
  const draw = vi.fn()
  const panel = { ...spec(), image: { width: 390, draw: () => ({ height: 200, draw }) } }
  await expect(copyImage(panel)).resolves.toBe('copied')
  expect(canvases[0].width).toBe(780)
  expect(draw).toHaveBeenCalledWith(ctx)
  expect(calls.filter(c => c.type === 'fillText').map(c => c.args[0])).toContain('RZS Stats — Standings')
})

it('defaults panels to 900 CSS pixels and guards oversized panels', async () => {
  const panel = { ...spec(), image: { draw: () => ({ height: 100, draw() {} }) } }
  await expect(copyImage(panel)).resolves.toBe('copied')
  expect(canvases[0].width).toBe(1800)
  await expect(copyImage({ ...panel, image: { draw: () => ({ height: 20000, draw() {} }) } })).resolves.toBe('toobig')
})

it('draws every team panel with missing data and the current widget visuals', async () => {
  vi.stubGlobal('Image', class { set src(value) { queueMicrotask(() => this.onerror()) } })
  const { headerSpec, fingerprintSpec, truthSpec, arcSpec, franchiseSpec, qbSpec, roadSpec, landscapeSpec } = await import('../components/team/specs')
  const team = { teamId: 1, displayName: 'Bears', abbrName: 'CHI', cityName: 'Chicago', conference: 'NFC', division: 'NFC North', gamesPlayed: 2, wins: 1, losses: 1, ties: 0 }
  const games = [
    { week: 0, home: true, opp: { abbrName: 'GB', displayName: 'Packers' }, result: 'W', teamScore: 21, oppScore: 14, winProb: 0.3, preElo: 1490, postElo: 1510, eloChange: 20, cumWins: 1, cumExpected: 0.3, upset: { label: 'Big upset', won: true, alpha: 0.32 } },
    { week: 1, home: false, opp: { abbrName: 'DET', displayName: 'Lions' }, result: 'L', teamScore: 7, oppScore: 14, winProb: 0.6, preElo: 1510, postElo: 1495, eloChange: -15, cumWins: 1, cumExpected: 0.9 },
  ]
  const panels = [
    headerSpec(team, 1, [{ label: 'Record', value: '1-1', note: '2nd in NFC North' }, { label: 'Elo', value: '1495', rank: { rank: 20, of: 32 }, delta: { up: false, text: '5 vs S103' } }]),
    fingerprintSpec(team, 1, [{ title: 'Offense', rows: [{ label: 'Points', text: '21', percentile: 75 }] }, { title: 'Defense', rows: [{ label: 'Points', text: '—', percentile: null }] }]),
    truthSpec(team, 1, [{ value: 1, label: 'Actual wins' }, { value: 0.8, label: 'PyPAT wins' }, { value: 0.9, label: 'Elo wins' }], games),
    arcSpec(team, 1, games),
    franchiseSpec(team, [{ season: 1, wins: 1, losses: 1, ties: 0, finalElo: 1495 }], [{ season: 0, week: 1, endElo: 1490 }, { season: 1, week: 0, endElo: 1510 }]),
    landscapeSpec([{ ...team, offense: { pointsPerDrive: 2, drives: 10 }, defense: { pointsPerDrive: 1.5, drives: 10 } }], 1, 1, team),
  ]
  ctx.rotate = vi.fn()
  const { FINGERPRINT_FOOTER, TRUTH_EXPLANATION, FRANCHISE_NOTE, LANDSCAPE_FOOTER, trajectoryCopy } = await import('../utils/teamProfileCopy')
  const footers = [null, FINGERPRINT_FOOTER, TRUTH_EXPLANATION, trajectoryCopy(5), FRANCHISE_NOTE, LANDSCAPE_FOOTER]
  for (const [i, panel] of panels.entries()) {
    const start = calls.length
    await expect(copyImage(panel), panel.name).resolves.toBe('copied')
    const output = calls.slice(start).filter(c => c.type === 'fillText').map(c => c.args[0]).join(' ')
    expect(output).toContain(panel.qualifier)
    if (footers[i]) expect(output).toContain(footers[i])
  }
  const texts = calls.filter(c => c.type === 'fillText').map(c => c.args[0])
  expect(texts).toEqual(expect.arrayContaining(['75', 'No data', 'Poor', 'Great', 'Actual wins', 'Big upset win', 'Peak 1510', 'Low 1490', 'Good O', 'Bad D']))
  const qualified = { playerName: 'Starter', qualified: true, tanya: 8 }
  const backup = { playerName: 'Backup', qualified: false, tanya: 2 }
  const qbs = qbSpec(team, 1, [qualified, backup], {}, [qualified, backup, { qualified: true, tanya: 4 }])
  await expect(copyImage(qbs)).resolves.toBe('copied')
  expect(qbs.cols.find(c => c.label === 'TANY/A').color(qualified)).toBe('rgb(22 163 74 / 0.420)')
  expect(qbs.cols.find(c => c.label === 'TANY/A').color(backup)).toBeUndefined()
  expect(calls).toContainEqual(expect.objectContaining({ type: 'fillText', args: expect.arrayContaining(['Backup']), style: '#646e7d' }))
  const road = roadSpec(team, 1, [{ ...games[0], oppElo: 1500, game: { homeWinProbability: 0.3, awayWinProbability: 0.7 } }], { text: '—' })
  await expect(copyImage(road)).resolves.toBe('copied')
  const roadText = calls.filter(c => c.type === 'fillText').map(c => c.args[0])
  expect(roadText).toContain('30%')
  expect(roadText).toContain('Win probability')
  expect(roadText.join(' ')).toContain(road.notes[0])
})

it('highlights the focused team last and fades the remaining Landscape logos', async () => {
  vi.stubGlobal('Image', class { set src(value) { queueMicrotask(() => this.onload()) } })
  const drawn = []
  ctx.drawImage = (...args) => drawn.push({ args, alpha: ctx.globalAlpha, filter: ctx.filter })
  ctx.rotate = vi.fn()
  const { drawChartPlot } = await import('../utils/chartImage')
  const chart = chartSpec()
  chart.points = chart.points.map((p, i) => ({ ...p, id: i + 1 }))
  await drawChartPlot(ctx, 900, 720, { ...chart, focus: 1, focusColor: '#123456' })
  expect(drawn.map(d => [d.alpha, d.filter, d.args[3]])).toEqual([[0.45, 'grayscale(1)', 26], [1, 'none', 44]])
  expect(ctx.arc).toHaveBeenCalledWith(expect.any(Number), expect.any(Number), 27, 0, Math.PI * 2)
  expect(ctx.strokeStyle).toBe('#123456')
})


it('keeps the PNG palette equal to the light theme tokens', () => {
  const css = readFileSync('src/index.css', 'utf8')
  const root = css.match(/:root\s*\{([^}]+)\}/)[1]
  for (const [name, color] of Object.entries(IMAGE)) {
    const channels = root.match(new RegExp(`--${name}:\\s*([\\d ]+);`))[1].trim().split(/\s+/).map(Number)
    const imageChannels = color.startsWith('#') ? color.slice(1).match(/../g).map(c => parseInt(c, 16)) : color.match(/\d+/g).map(Number)
    expect(imageChannels, name).toEqual(channels)
  }
})

it('draws rivalry wins and ties as separate shares on a red track and colors point differences', async () => {
  vi.stubGlobal('Image', class { set src(value) { queueMicrotask(() => this.onerror()) } })
  const { rivalrySpec } = await import('../components/team/specs')
  const row = { opp: { displayName: 'Bears' }, games: 4, w: 1, l: 2, t: 1, diff: 7, pf: 60, pa: 53, last: { season: 1, week: 0, result: 'W', teamScore: 20, oppScore: 13 } }
  const table = rivalrySpec({ displayName: 'Aces' }, [row, { ...row, diff: -7 }, { ...row, diff: 0 }], { key: 'games', asc: false }, 3)
  const alpha = []
  const fillRect = ctx.fillRect.bind(ctx)
  ctx.fillRect = (...args) => {
    if (args[3] === 8) alpha.push(ctx.globalAlpha)
    fillRect(...args)
  }
  await expect(copyImage(table.imageSpec)).resolves.toBe('copied')
  expect(alpha.slice(0, 3)).toEqual([0.5, 0.8, 0.6])
  expect(ctx.roundRect).toHaveBeenCalledWith(expect.any(Number), expect.any(Number), 80, 8, 4)
  const bars = calls.filter(c => c.type === 'fillRect' && c.args[3] === 8)
  expect(bars.slice(0, 3).map(c => [c.style, c.args[2]])).toEqual([[IMAGE.bad, 80], [IMAGE.good, 20], [IMAGE.muted, 20]])
  expect(bars[2].args[0]).toBe(bars[1].args[0] + 20)
  for (const [value, tone] of [['+7', IMAGE.good], ['-7', IMAGE.bad], ['0', IMAGE.ink]]) {
    expect(calls).toContainEqual(expect.objectContaining({ type: 'fillText', style: tone, args: expect.arrayContaining([value]) }))
  }
  const { toRows } = await import('../utils/exportTable')
  expect(toRows(table)[0]).toEqual(['Opponent', 'Record', 'GP', 'W', 'L', 'T', 'Point Diff', 'Pts/G For–Against', 'Last meeting', 'Pts/G For', 'Pts/G Against'])
})

it('draws each row accent after the cell backgrounds', async () => {
  const table = spec()
  table.rows.push(table.rows[0])
  table.rowAccent = (_, i) => i ? '#000000' : '#123456'
  await copyImage(table)
  const accents = calls.filter(c => c.type === 'fillRect' && ['#123456', '#000000'].includes(c.style))
  expect(accents.map(c => [c.style, c.args])).toEqual([['#123456', [0, 80, 4, 23]], ['#000000', [0, 104, 4, 23]]])
})

it.each([6, 7, 8])('fills the last header row with %i values and wraps playoff context inside the frame', async count => {
  vi.stubGlobal('Image', class { set src(value) { queueMicrotask(() => this.onerror()) } })
  const { headerSpec } = await import('../components/team/specs')
  const kpis = [...Array.from({ length: count - 1 }, (_, i) => ({ label: `Metric ${i}`, value: '10' })), { label: 'Playoffs', value: '100%', rank: { rank: 1, of: 32 }, note: '6th seed · Wild card · Clinched playoffs · Eliminated from the division' }]
  const spec = headerSpec({ displayName: 'Bears', abbrName: 'CHI' }, 1, kpis)
  const panel = await spec.image.draw(ctx, 390)
  expect(panel.height).toBeGreaterThan(164 + 3 * 126)
  expect((await spec.image.draw(ctx, 390)).height).toBe(panel.height)
  panel.draw(ctx)
  const texts = calls.filter(c => c.type === 'fillText')
  expect(texts.map(c => c.args[0]).join(' ')).toContain(kpis.at(-1).note)
  expect(texts.map(c => c.args[0])).toEqual(expect.arrayContaining(['Playoffs', '100%', '1st of 32']))
  expect(texts.every(c => c.args[2] < panel.height)).toBe(true)
  const cells = calls.filter(c => c.type === 'fillRect' && c.args[1] >= 164)
  expect(cells.at(-1).args[2]).toBe((count % 2 ? 390 : 195) - 2)
  const noteRows = texts.filter(c => c.args[2] >= 164 + Math.floor((count - 1) / 2) * 126 + 89)
  expect(noteRows.length).toBeGreaterThan(1)
  expect(noteRows.every(c => c.args[1] + ctx.measureText(c.args[0]).width <= 390 - 12)).toBe(true)
  const { toRows, aiText } = await import('../utils/exportTable')
  expect(toRows(spec).at(-1)).toEqual(['Playoffs', '1', '1st of 32', kpis.at(-1).note, '', '1', '32'])
  expect(aiText(spec)).toContain('Clinched playoffs')
})

it.each(['live', 'finished', 'no history', 'one snapshot', 'no next game', 'no title data', 'clinched', 'eliminated'])('draws the playoff outlook card for %s', async state => {
  vi.stubGlobal('Image', class { set src(value) { queueMicrotask(() => this.onerror()) } })
  const { playoffOutlookImage } = await import('../components/team/images')
  const { probShade, chanceShade, SEED_COLORS } = await import('../utils/playoffOdds')
  ctx.measureText.mockImplementation(value => ({ width: value.length * parseFloat(ctx.font.match(/([\d.]+)px/)[1]) / 14 * (ctx.font.startsWith('bold') ? 8 : 7) }))
  const finished = state === 'finished'
  const p = state === 'clinched' ? 1 : state === 'eliminated' ? 0 : 0.65
  const badges = state === 'clinched' ? ['Clinched playoffs'] : state === 'eliminated' ? ['Eliminated from the playoffs'] : []
  const image = playoffOutlookImage({
    team: { primaryColor: '16727040' }, probability: p, probabilityText: `${p * 100}%`, badges,
    status: '6th seed (wild card)', finished, story: '8-6 and currently a wild card; a win over Bears gives them a 75% playoff probability, while a loss leaves 40%.',
    stages: ['Make playoffs', 'Reach round 2', 'Conference final', 'Super Bowl', 'Champion'].map((label, i) => ({ label, p: i ? state === 'no title data' ? undefined : 0.2 : p, text: i ? state === 'no title data' ? '—' : '20%' : `${p * 100}%` })),
    preplayoff: finished, seedOdds: [0.01, 0.02, 0.03, 0.04, 0.1, 0.3, 0.15],
    points: state === 'no history' ? [] : state === 'one snapshot' ? [{ week: 0, p: 0.4 }] : [{ week: 0, p: 0.4 }, { week: 1, p: 0.65 }, { week: null, p: 0.7 }],
    next: finished || state === 'no next game' ? null : { side: 'away', ifWin: { playoffs: 0.75 }, ifLoss: { playoffs: 0.4 } },
    opp: { abbrName: 'CHI', displayName: 'Bears' }, week: 15, rank: 3,
  })
  const panel = await image.draw(ctx, 900)
  expect(panel.height).toBeGreaterThan(0)
  expect((await image.draw(ctx, 900)).height).toBe(panel.height)
  panel.draw(ctx)
  const texts = calls.filter(c => c.type === 'fillText')
  const panelWidth = (900 - 40 - 48) / 3
  const headline = texts.filter(c => c.args[1] === 20 && c.font === 'bold 14px sans-serif')
  expect(headline.length).toBeGreaterThan(finished ? 0 : 1)
  expect(headline.map(c => c.args[0]).join(' ')).toBe(`${finished ? 'Final seed: ' : 'If the season ended today: '}6th seed (wild card)`)
  for (const row of headline) {
    ctx.font = row.font
    expect(ctx.measureText(row.args[0]).width).toBeLessThanOrEqual(panelWidth)
  }
  const caption = texts.find(c => c.args[0] === 'Playoff probability')
  expect(caption.font).toBe('10px sans-serif')
  ctx.font = caption.font
  const captionWidth = ctx.measureText(caption.args[0]).width
  const cx = 20 + panelWidth / 2
  expect(caption.args[1] + captionWidth / 2).toBeCloseTo(cx)
  expect(Math.hypot(captionWidth / 2, caption.args[2] - 108)).toBeLessThan(68 - 6 - 8)
  const output = texts.map(c => c.args[0]).join(' ')
  for (const value of ['Playoff probability', `${p * 100}%`, 'ROAD TO THE TITLE', 'Reach round 2', state === 'no title data' ? '—' : '20%', 'Division winners', 'Wild cards', 'Out:', '6th seed (wild card)', ...badges]) expect(output).toContain(value)
  expect(output).toContain(finished ? 'Final seed:' : 'If the season ended today:')
  expect(output.includes('MOMENTUM')).toBe(!['no history', 'one snapshot'].includes(state))
  if (!['no history', 'one snapshot'].includes(state)) {
    expect(output).toContain('Biggest weekly jump: +25 pp')
    expect(output).toContain('Final')
  }
  if (finished) expect(output).toContain('Pre-playoff projection')
  if (!finished && state !== 'no next game') {
    for (const value of ['@ Bears', 'Win → 75% ▲', 'Lose → 40% ▼', '3rd biggest game this week']) expect(output).toContain(value)
  } else expect(output).not.toContain('NEXT GAME')
  expect(texts.every(c => c.args[2] < panel.height)).toBe(true)
  const colors = calls.filter(c => c.type === 'fillStyle').map(c => c.value)
  expect(colors).toEqual(expect.arrayContaining([...SEED_COLORS, '#ff3c00', probShade(p), ...(state === 'no title data' ? [] : [chanceShade(0.2)])]))
})

it('reserves marker width and a wrapped legend band above the header', async () => {
  const { layoutTable } = await import('../utils/tableImage')
  const { CLINCH_LEGEND } = await import('../utils/clinchMarks')
  const table = { name: 'X', rows: [{ team: 'A'.repeat(50) }], cols: [{ label: 'Team', text: r => r.team }] }
  const plain = await layoutTable(table, ctx)
  const marked = await layoutTable({ ...table, cols: [{ ...table.cols[0], badges: () => [{ kind: 'mark', goal: 'division', state: 'clinched' }, { kind: 'mark', goal: 'oneSeed', state: 'eliminated' }] }] }, ctx)
  expect(marked.width - plain.width).toBe(38)
  const legend = await layoutTable({ ...table, context: [{ kind: 'legend', items: CLINCH_LEGEND }] }, ctx)
  expect(legend.height - plain.height).toBe(48)
  vi.stubGlobal('Path2D', class { constructor(d) { this.d = d } })
  legend.draw(ctx)
  const header = calls.find(c => c.type === 'fillText' && c.args[0] === 'Team')
  const labels = calls.filter(c => c.type === 'fillText' && CLINCH_LEGEND.some(item => item.label === c.args[0]))
  expect(labels).toHaveLength(5)
  expect(labels.every(c => c.args[2] < header.args[2] && c.args[1] + ctx.measureText(c.args[0]).width <= legend.width - 10)).toBe(true)
})

it('draws shared clinch paths with fills, strokes, colors and row spacing', async () => {
  const { layoutTable } = await import('../utils/tableImage')
  const { CLINCH_PATHS } = await import('../utils/clinchMarks')
  const paths = []
  vi.stubGlobal('Path2D', class { constructor(d) { this.d = d; paths.push(d) } })
  const strokes = []
  ctx.stroke.mockImplementation(path => strokes.push({ d: path.d, color: ctx.strokeStyle, width: ctx.lineWidth, cap: ctx.lineCap, join: ctx.lineJoin }))
  const translate = vi.spyOn(ctx, 'translate')
  const table = spec()
  table.cols[0].image = { badges: () => [{ kind: 'mark', goal: 'oneSeed', state: 'clinched' }, { kind: 'mark', goal: 'division', state: 'eliminated' }] }
  table.cols.push({ label: 'Clinch status', text: () => 'hidden', imageHidden: true })
  const layout = await layoutTable(table, ctx)
  layout.draw(ctx)
  expect(paths).toEqual([...CLINCH_PATHS.oneSeed.clinched, ...CLINCH_PATHS.division.eliminated].map(p => p.d))
  expect(ctx.fill).toHaveBeenCalledWith(expect.objectContaining({ d: CLINCH_PATHS.oneSeed.clinched[0].d }))
  expect(strokes.map(s => [s.color, s.width])).toEqual([[IMAGE.good, 1.5], [IMAGE.bg, 1.5], [IMAGE.muted, 1.5], [IMAGE.muted, 2]])
  expect(strokes.every(s => s.cap === 'round' && s.join === 'round')).toBe(true)
  expect(ctx.scale).toHaveBeenCalledWith(14 / 16, 14 / 16)
  expect(translate).toHaveBeenCalledWith(58, 31)
  expect(translate).toHaveBeenCalledWith(76, 31)
  expect(calls.some(c => c.type === 'fillText' && c.args[0] === 'hidden')).toBe(false)
})

it('draws badges without native rounded rectangles', async () => {
  delete ctx.roundRect
  ctx.arcTo = vi.fn()
  const table = spec()
  table.context = [{ kind: 'legend', items: [{ label: 'Legend', chip: true }] }]
  table.cols[0].badges = () => [{ kind: 'chip', text: 'Test', tone: 'muted' }]
  await expect(copyImage(table)).resolves.toBe('copied')
  expect(ctx.arcTo).toHaveBeenCalled()
})
