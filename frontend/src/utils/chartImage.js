import { getTicksOfScale } from 'recharts/es6/util/ChartUtils'
import { formatOdds, LOSS, WIN, probShade, swingShade, swingPoints } from './playoffOdds'
import { IMAGE, imageFrame, copyPng } from './tableImage'
import { loadLogo } from './teamLogo'

export async function drawChart(spec) {
  const { name, qualifier = '' } = spec
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas context unavailable')
  const title = `RZS Stats — ${name}`
  const footer = `${window.location.host} · ${new Date().toISOString().slice(0, 10)}`
  ctx.font = 'bold 18px sans-serif'
  let width = Math.max(900, ctx.measureText(title).width + 20)
  ctx.font = '12px sans-serif'
  width = Math.ceil(Math.max(width, ctx.measureText(qualifier).width + 20, ctx.measureText(footer).width + 20))
  const height = 720
  const frame = imageFrame(spec, width, height - 80, canvas)
  if (!frame) return null
  await drawChartPlot(ctx, width, height + frame.top - 54, spec, 70 + frame.top - 54)
  frame.finish()
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('PNG encoding failed')), 'image/png'))
}

const offenseCorners = focus => [false, true].flatMap(right => [false, true].map(bottom => ({
  right, bottom, lines: [`${right ? 'Good' : 'Bad'} ${focus != null ? 'O' : 'offense'}`, `${bottom ? 'Bad' : 'Good'} ${focus != null ? 'D' : 'defense'}`],
})))

export async function drawChartPlot(ctx, width, height, {
  points, league, xScale, yScale, focus, focusColor = IMAGE.accent, corners = offenseCorners(focus), ends,
  xTitle = 'Offense points per drive → better', yTitle = 'Defense points allowed per drive → better',
  tickFormat = v => v.toFixed(1), logoSize = 44, fadedSize = 26,
}, plotTop = 70) {
  ctx.font = '12px sans-serif'
  ctx.fillStyle = IMAGE.muted
  const left = 80, right = width - 30, top = plotTop, bottom = height - 80
  const x = value => left + (value - xScale.domain[0]) / (xScale.domain[1] - xScale.domain[0]) * (right - left)
  const y = value => top + (value - yScale.domain[0]) / (yScale.domain[1] - yScale.domain[0]) * (bottom - top)
  const line = (x1, y1, x2, y2) => {
    ctx.beginPath()
    ctx.moveTo(x1, y1)
    ctx.lineTo(x2, y2)
    ctx.stroke()
  }
  for (const corner of corners.filter(c => c.fill)) {
    const [x0, x1] = corner.right ? [x(league), right] : [left, x(league)]
    const [y0, y1] = corner.bottom ? [y(league), bottom] : [top, y(league)]
    ctx.fillStyle = corner.fill
    ctx.fillRect(x0, y0, x1 - x0, y1 - y0)
  }
  ctx.fillStyle = IMAGE.muted
  ctx.strokeStyle = IMAGE.line
  ctx.setLineDash([2, 4])
  ctx.textAlign = 'center'
  xScale.ticks.forEach(tick => {
    line(x(tick), top, x(tick), bottom)
    ctx.fillText(tickFormat(tick), x(tick), bottom + 16)
  })
  ctx.textAlign = 'right'
  yScale.ticks.forEach(tick => {
    line(left, y(tick), right, y(tick))
    ctx.fillText(tickFormat(tick), left - 10, y(tick))
  })
  ctx.setLineDash([])
  line(left, top, left, bottom)
  line(left, bottom, right, bottom)
  ctx.textAlign = 'center'
  ctx.fillText(xTitle, (left + right) / 2, bottom + 44)
  ctx.save()
  ctx.translate(20, (top + bottom) / 2)
  ctx.rotate(-Math.PI / 2)
  ctx.fillText(yTitle, 0, 0)
  ctx.restore()
  if (ends) {
    ctx.font = 'bold 12px sans-serif'
    ends.forEach((end, i) => {
      ctx.fillStyle = end.color
      ctx.textAlign = i ? 'right' : 'left'
      ctx.fillText(end.text, i ? right : left, bottom + 44)
      ctx.save()
      ctx.translate(20, (top + bottom) / 2)
      ctx.rotate(-Math.PI / 2)
      ctx.fillText(end.text, (i ? 1 : -1) * (bottom - top) / 2, 0)
      ctx.restore()
    })
    ctx.font = '12px sans-serif'
  }
  ctx.strokeStyle = IMAGE.muted
  ctx.setLineDash([4, 4])
  if (Number.isFinite(league)) {
    line(x(league), top, x(league), bottom)
    line(left, y(league), right, y(league))
  }
  ctx.setLineDash([])
  ctx.font = 'bold 12px sans-serif'
  for (const corner of corners) {
    ctx.fillStyle = corner.color ?? IMAGE.muted
    ctx.textAlign = corner.right ? 'right' : 'left'
    const labelX = corner.right ? right - 8 : left + 8
    const labelY = corner.bottom ? bottom - 30 : top + 18
    corner.lines.forEach((text, i) => ctx.fillText(text, labelX, labelY + i * 15))
  }
  const logos = await Promise.all(points.map(point => loadLogo(point.abbr)))
  ctx.textAlign = 'center'
  ctx.fillStyle = IMAGE.ink
  const order = points.map((point, i) => ({ point, i }))
  if (focus != null) order.sort((a, b) => Number(a.point.id === focus) - Number(b.point.id === focus))
  order.forEach(({ point, i }) => {
    ctx.save()
    if (focus != null) {
      ctx.globalAlpha = point.id === focus ? 1 : 0.45
      ctx.filter = point.id === focus ? 'none' : 'grayscale(1)'
      if (point.id === focus) {
        ctx.beginPath()
        ctx.arc(x(point.x), y(point.y), logoSize / 2 + 5, 0, Math.PI * 2)
        ctx.fillStyle = IMAGE.bg
        ctx.fill()
        ctx.strokeStyle = focusColor
        ctx.lineWidth = 3
        ctx.stroke()
      }
    }
    if (logos[i]) {
      try {
        const size = focus != null && point.id !== focus ? fadedSize : logoSize
        ctx.drawImage(logos[i], x(point.x) - size / 2, y(point.y) - size / 2, size, size)
        ctx.restore()
        return
      } catch {
        // A decoded image can still be unavailable to draw.
      }
    }
    ctx.fillStyle = IMAGE.ink
    ctx.fillText(point.abbr, x(point.x), y(point.y))
    ctx.restore()
  })
}

export function copyChartImage(spec) {
  return copyPng(spec, drawChart(spec))
}

export async function leveragePanel(ctx, width, rows, goal) {
  const logos = await Promise.all(rows.map(r => loadLogo(r.team.abbrName)))
  const x = p => 365 + p * (width - 535)
  return {
    height: rows.length * 48 + 36,
    draw(ctx) {
      ctx.font = 'bold 12px sans-serif'
      ctx.textAlign = 'left'
      ctx.fillStyle = IMAGE.muted
      for (const [label, left] of [['Team', 10], ['Opp', 220], ['If lose', 295], ['Range', 365], ['If win', width - 145], ['Swing', width - 65]]) ctx.fillText(label, left, 16)
      ctx.font = '12px sans-serif'
      rows.forEach((r, i) => {
        const top = 32 + i * 48, y = top + 18
        ctx.fillStyle = i % 2 ? IMAGE.surface : IMAGE.bg
        ctx.fillRect(0, top, width, 48)
        for (const [left, cellWidth, shade, text] of [
          [285, 70, probShade(r.ifLoss[goal]), formatOdds(r.ifLoss[goal], r.proven)],
          [width - 155, 75, probShade(r.ifWin[goal]), formatOdds(r.ifWin[goal], r.proven)],
          [width - 75, 75, swingShade(swingPoints(r, goal)), `${Math.round(swingPoints(r, goal))} pp`],
        ]) {
          if (shade) { ctx.fillStyle = shade; ctx.fillRect(left, top, cellWidth, 48) }
          ctx.fillStyle = IMAGE.ink
          ctx.textAlign = 'right'
          ctx.fillText(text, left + cellWidth - 8, y)
        }
        ctx.textAlign = 'left'
        ctx.fillStyle = IMAGE.ink
        ctx.font = 'bold 12px sans-serif'
        ctx.fillText(r.team.displayName, 10, y, 200)
        ctx.font = '12px sans-serif'
        ctx.fillText(`${r.side === 'home' ? 'vs' : '@'} ${r.opp.abbrName}`, 220, y)
        ctx.fillStyle = IMAGE.line
        ctx.fillRect(x(0), y - 1, x(1) - x(0), 1)
        const low = Math.min(r.ifLoss[goal], r.ifWin[goal]), high = Math.max(r.ifLoss[goal], r.ifWin[goal])
        const loss = LOSS.split(' ').map(Number), win = WIN.split(' ').map(Number)
        for (let step = 0; step < 100; step++) {
          ctx.fillStyle = `rgb(${loss.map((v, channel) => Math.round(v + (win[channel] - v) * step / 99)).join(' ')})`
          ctx.fillRect(x(low + (high - low) * step / 100), y - 2, (x(high) - x(low)) / 100, 4)
        }
        for (const [p, color] of [[r.ifLoss[goal], `rgb(${LOSS})`], [r.ifWin[goal], `rgb(${WIN})`]]) {
          ctx.fillStyle = color
          ctx.beginPath(); ctx.arc(x(p), y, 4, 0, Math.PI * 2); ctx.fill()
        }
        if (logos[i]) ctx.drawImage(logos[i], x(r.current[goal]) - 10, y - 10, 20, 20)
        else { ctx.textAlign = 'center'; ctx.fillStyle = IMAGE.ink; ctx.fillText(r.team.abbrName, x(r.current[goal]), y) }
        ctx.textAlign = 'center'
        ctx.fillStyle = IMAGE.muted
        ctx.fillText(formatOdds(r.current[goal], r.proven), x(r.current[goal]), y + 19)
      })
    },
  }
}

export function lineChartPanel(ctx, width, { series, xLabels, xTicks = xLabels.map((_, i) => i), yDomain, yTicks, yFormat = String, allowDecimals = true, reversed = false, height = 360, references = [], rightInset = 30, gridDash = [2, 4], verticalGrid = true, axes = true }) {
  const left = 55, right = width - rightInset, top = 15, bottom = top + height
  const x = i => xLabels.length <= 1 ? (left + right) / 2 : left + i / (xLabels.length - 1) * (right - left)
  const ticks = yTicks ?? getTicksOfScale({ domain: () => yDomain }, { scale: 'linear', type: 'number', tickCount: 5, allowDecimals }).niceTicks
  const span = yDomain[1] - yDomain[0]
  const y = value => {
    const fraction = span ? (value - yDomain[0]) / span : .5
    return reversed ? top + fraction * height : bottom - fraction * height
  }
  const line = (x1, y1, x2, y2) => { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke() }
  return {
    height: bottom + 40,
    draw(ctx) {
      ctx.save()
      ctx.font = '12px sans-serif'
      ctx.fillStyle = IMAGE.muted
      ctx.lineWidth = 1
      ctx.strokeStyle = IMAGE.line
      ctx.setLineDash(gridDash)
      ctx.textAlign = 'right'
      for (const tick of ticks) {
        line(left, y(tick), right, y(tick))
        ctx.fillText(yFormat(tick), left - 8, y(tick) + 4)
      }
      ctx.textAlign = 'center'
      let lastRight = -Infinity
      for (const tick of xTicks) {
        if (verticalGrid) line(x(tick), top, x(tick), bottom)
        const label = xLabels[tick]
        const half = ctx.measureText(label).width / 2
        const labelX = Math.max(half + 4, Math.min(width - half - 4, x(tick)))
        if (labelX - half > lastRight + 16) {
          ctx.fillText(label, labelX, bottom + 22)
          lastRight = labelX + half
        }
      }
      ctx.setLineDash([])
      if (axes) { line(left, top, left, bottom); line(left, bottom, right, bottom) }
      for (const ref of references) {
        ctx.strokeStyle = ref.color ?? IMAGE.muted
        ctx.setLineDash(ref.dash ?? [])
        if (ref.x != null) line(x(ref.x), top, x(ref.x), bottom)
        else if (ref.y >= yDomain[0] && ref.y <= yDomain[1]) line(left, y(ref.y), right, y(ref.y))
      }
      for (const s of series) {
        ctx.strokeStyle = ctx.fillStyle = s.color
        ctx.lineWidth = s.width ?? 1.5
        ctx.globalAlpha = s.alpha ?? 1
        ctx.setLineDash(s.dash ? (Array.isArray(s.dash) ? s.dash : s.dash.split(' ').map(Number)) : [])
        const segments = [[]]
        s.points.forEach((value, i) => {
          if (value == null || !Number.isFinite(value)) {
            if (!s.connectNulls && segments[segments.length - 1].length) segments.push([])
          } else segments[segments.length - 1].push([x(i), y(value)])
        })
        ctx.beginPath()
        for (const points of segments.filter(points => points.length)) {
          ctx.moveTo(...points[0])
          if (s.curve === 'monotone' && points.length > 2) {
            // Match Recharts' monotoneX interpolation (Steffen tangents).
            const slopes = points.slice(1).map((p, i) => (p[1] - points[i][1]) / (p[0] - points[i][0]))
            const tangents = points.map((p, i) => {
              if (!i || i === points.length - 1) return 0
              const h0 = p[0] - points[i - 1][0], h1 = points[i + 1][0] - p[0]
              const a = slopes[i - 1], b = slopes[i], average = (a * h1 + b * h0) / (h0 + h1)
              return (Math.sign(a) + Math.sign(b)) * Math.min(Math.abs(a), Math.abs(b), Math.abs(average) / 2)
            })
            tangents[0] = (3 * slopes[0] - tangents[1]) / 2
            tangents[points.length - 1] = (3 * slopes[slopes.length - 1] - tangents[tangents.length - 2]) / 2
            points.slice(1).forEach((p, i) => {
              const previous = points[i], dx = (p[0] - previous[0]) / 3
              ctx.bezierCurveTo(previous[0] + dx, previous[1] + dx * tangents[i], p[0] - dx, p[1] - dx * tangents[i + 1], ...p)
            })
          } else points.slice(1).forEach(p => ctx.lineTo(...p))
        }
        ctx.stroke()
        if (s.dot) for (const points of segments) for (const p of points) {
          ctx.beginPath(); ctx.arc(...p, s.dot, 0, Math.PI * 2); ctx.fill()
        }
      }
      ctx.restore()
    },
  }
}

export function oddsHistoryPanel(ctx, width, rows, teams, weekText) {
  return lineChartPanel(ctx, width, {
    xLabels: rows.map(r => weekText(r.week)), yDomain: [0, 1], yTicks: [0, .25, .5, .75, 1], yFormat: p => `${p * 100}%`, height: 285, rightInset: 20, gridDash: [], verticalGrid: false, axes: false,
    series: teams.map(t => ({ name: t.displayName, color: t.color, dash: t.dash, width: 2, dot: 3, points: rows.map(r => r[t.teamId]) })),
  })
}
