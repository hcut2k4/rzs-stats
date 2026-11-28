import { lineChartPanel } from '../utils/chartImage'
import { recordingCanvas } from './exportParity'

it('draws every series with its color, dash, emphasis and matching legend samples inside the panel', () => {
  const ctx = recordingCanvas()
  const panel = lineChartPanel(ctx, 600, {
    xLabels: ['Week 1', 'Week 2', 'Final'], yDomain: [0, 1], yTicks: [0, .5, 1], yFormat: p => `${p * 100}%`,
    series: [
      { color: '#123456', dash: '8 3 2 3', width: 3, alpha: 1, points: [.2, .7, .8], curve: 'monotone' },
      { color: '#abcdef', dash: [2, 4], width: 1.5, alpha: .12, points: [.6, .4, .5] },
    ],
    legend: [{ label: 'Bills', line: 'solid', color: '#123456', dash: '8 3 2 3' }, { label: 'Dolphins', line: 'solid', color: '#abcdef', dash: [2, 4] }],
  })
  panel.draw(ctx)
  const strokes = ctx.log.filter(call => call.type === 'stroke' && ['#123456', '#abcdef'].includes(call.color))
  expect(strokes).toHaveLength(4)
  expect(strokes.map(s => s.dash)).toEqual([[8, 3, 2, 3], [2, 4], [8, 3, 2, 3], [2, 4]])
  expect(strokes.slice(2).map(s => [s.color, s.width, s.alpha])).toEqual([['#123456', 3, 1], ['#abcdef', 1.5, .12]])
  expect(strokes[2].path.map(p => p.op)).toEqual(['move', 'curve', 'curve'])
  expect(ctx.log.filter(c => c.type === 'text').map(c => c.text)).toEqual(expect.arrayContaining(['Bills', 'Dolphins', '0%', '50%', '100%', 'Week 1', 'Final']))
  for (const call of ctx.log) {
    const coordinates = call.path ?? (call.type === 'text' ? [call] : [])
    for (const point of coordinates) {
      for (const [key, value] of Object.entries(point)) {
        if (key.startsWith('x')) { expect(value).toBeGreaterThanOrEqual(0); expect(value).toBeLessThanOrEqual(600) }
        if (key.startsWith('y')) { expect(value).toBeGreaterThanOrEqual(0); expect(value).toBeLessThanOrEqual(panel.height) }
      }
    }
  }
  expect(ctx.globalAlpha).toBe(1)
})

it('places rank one at the top only with a reversed axis and connects sparse QB points', () => {
  for (const reversed of [false, true]) {
    const ctx = recordingCanvas()
    lineChartPanel(ctx, 900, { xLabels: ['A', 'B', 'C'], yDomain: [1, 4], yTicks: [1, 2, 3, 4], reversed,
      series: [{ color: 'red', points: [1, null, 4], connectNulls: true }, { color: 'blue', points: [1, null, 4] }],
    }).draw(ctx)
    const red = ctx.log.find(c => c.type === 'stroke' && c.color === 'red')
    const blue = ctx.log.find(c => c.type === 'stroke' && c.color === 'blue')
    expect(red.path.map(p => p.op)).toEqual(['move', 'line'])
    expect(blue.path.map(p => p.op)).toEqual(['move', 'move'])
    expect(red.path[0].y < red.path[1].y).toBe(reversed)
  }
})

it('centers a single snapshot and keeps equal-value and empty charts finite', () => {
  for (const points of [[1], []]) {
    const ctx = recordingCanvas()
    const panel = lineChartPanel(ctx, 900, { xLabels: points.map(() => 'Final'), yDomain: [1, 1], yTicks: [1], series: [{ color: 'red', points }] })
    panel.draw(ctx)
    const path = ctx.log.find(c => c.type === 'stroke' && c.color === 'red').path
    if (points.length) expect(path[0].x).toBe(462.5)
    expect(path.every(p => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true)
  }
})
