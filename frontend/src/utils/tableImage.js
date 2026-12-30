import { CLINCH_PATHS } from './clinchMarks'
import { fileStem, downloadBlob, badgeText } from './exportTable'
import { loadLogo } from './teamLogo'
import { goodBadColor } from './heat'

export function roundedRect(ctx, x, y, width, height, radius) {
  if (ctx.roundRect) return ctx.roundRect(x, y, width, height, radius)
  const r = Math.min(radius, width / 2, height / 2)
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + width, y, x + width, y + height, r)
  ctx.arcTo(x + width, y + height, x, y + height, r)
  ctx.arcTo(x, y + height, x, y, r)
  ctx.arcTo(x, y, x + width, y, r)
  ctx.closePath()
}

export const IMAGE = { bg: '#ffffff', surface: 'rgb(245 247 250)', ink: '#0f172a', muted: '#646e7d', line: '#dfe3e9', accent: '#1d4ed8', good: '#16a34a', bad: '#dc2626' }

const MAX_AREA = 16_000_000
const MAX_SIDE = 16384

export function chooseScale(cssWidth, cssHeight) {
  for (const scale of [2, 1]) {
    const width = Math.ceil(cssWidth * scale)
    const height = Math.ceil(cssHeight * scale)
    if (width > 0 && height > 0 && width <= MAX_SIDE && height <= MAX_SIDE && width * height <= MAX_AREA) return scale
  }
  return null
}

export function wrapText(ctx, text, width) {
  const lines = ['']
  for (const word of String(text ?? '').split(/\s+/)) {
    const i = lines.length - 1
    const line = lines[i] ? `${lines[i]} ${word}` : word
    if (lines[i] && ctx.measureText(line).width > width) lines.push(word)
    else lines[i] = line
  }
  return lines
}

export function imageFrame(spec, width, contentHeight, canvas = document.createElement('canvas')) {
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas context unavailable')
  ctx.font = '12px sans-serif'
  const lines = wrapText(ctx, spec.qualifier, width - 20)
  const context = layoutContext(ctx, spec.context, width)
  const qualifierBottom = 54 + (lines.length - 1) * 16
  const top = qualifierBottom + context.above.height
  const height = top + contentHeight + context.below.height + 26
  const scale = chooseScale(width, height)
  if (!scale) return null
  canvas.width = Math.ceil(width * scale)
  canvas.height = Math.ceil(height * scale)
  ctx.scale(scale, scale)
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  ctx.fillStyle = IMAGE.bg
  ctx.fillRect(0, 0, width, height)
  ctx.fillStyle = IMAGE.ink
  ctx.font = 'bold 18px sans-serif'
  const title = `RZS Stats — ${spec.name}`
  if (ctx.measureText(title).width > width - 20) ctx.fillText(title, 10, 19, width - 20)
  else ctx.fillText(title, 10, 19)
  ctx.font = '12px sans-serif'
  ctx.fillStyle = IMAGE.muted
  lines.forEach((line, i) => ctx.fillText(line, 10, 40 + i * 16))
  context.above.draw(ctx, 0, qualifierBottom)
  return { canvas, ctx, top, finish() {
    ctx.textAlign = 'left'
    ctx.font = '12px sans-serif'
    ctx.fillStyle = IMAGE.muted
    context.below.draw(ctx, 0, top + contentHeight)
    ctx.fillText(`${window.location.host} · ${new Date().toISOString().slice(0, 10)}`, 10, height - 13)
    return canvas
  } }
}

export function drawMark(ctx, mark, x, y) {
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(14 / 16, 14 / 16)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (const path of CLINCH_PATHS[mark.goal][mark.state]) {
    const shape = new Path2D(path.d)
    ctx.fillStyle = ctx.strokeStyle = IMAGE[path.role]
    ctx.lineWidth = path.strokeWidth ?? 1.5
    if (path.fill) ctx.fill(shape)
    if (path.stroke) ctx.stroke(shape)
  }
  ctx.restore()
}

const badgeWidth = (ctx, badge) => badge.kind === 'mark' ? 14 : ctx.measureText(badgeText(badge)).width + (badge.kind === 'chip' ? 12 : 0)
const badgesWidth = (ctx, badges) => badges.length ? 6 + badges.reduce((sum, badge) => sum + badgeWidth(ctx, badge), 0) + (badges.length - 1) * 4 : 0

function drawBadge(ctx, badge, x, y) {
  if (badge.kind === 'mark') return drawMark(ctx, badge, x, y + 5)
  ctx.save()
  ctx.font = '11px sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = ctx.strokeStyle = IMAGE[badge.tone ?? (badge.kind === 'arrow' ? badge.dir === 'up' ? 'good' : 'bad' : 'muted')]
  if (badge.kind === 'chip') {
    ctx.beginPath()
    roundedRect(ctx, x, y + 3, badgeWidth(ctx, badge), 18, 9)
    ctx.stroke()
  }
  ctx.fillText(badgeText(badge), x + (badge.kind === 'chip' ? 6 : 0), y + 12)
  ctx.restore()
}

export function layoutContext(ctx, blocks = [], width) {
  const layout = selected => {
    let height = 0
    const draws = []
    ctx.font = '12px sans-serif'
    for (const block of selected) {
      if (block.text) {
        const lines = wrapText(ctx, block.text, width - 20)
        const top = height
        draws.push(ctx => lines.forEach((line, i) => ctx.fillText(line, 10, top + 11 + i * 16, width - 20)))
        height += lines.length * 16 + 6
      }
      let x = 10
      const top = height
      let y = top
      for (const item of block.items ?? []) {
        const symbol = item.line ? (item.sampleWidth ?? 18) + (item.sampleWidth ? 8 : 0) : item.mark || item.swatch ? 18 : 0
        const lines = wrapText(ctx, item.label, width - 20 - symbol)
        const w = Math.min(width - 20, symbol + Math.max(...lines.map(line => ctx.measureText(line).width)) + (item.chip ? 12 : 0))
        if (x > 10 && x + w > width - 10) { x = 10; y += 22 }
        const left = x, rowY = y
        draws.push(ctx => {
          if (item.mark) drawMark(ctx, item.mark, left, rowY + 4)
          if (item.chip) {
            ctx.strokeStyle = item.bold ? IMAGE.ink : IMAGE.line
            ctx.lineWidth = 1
            ctx.setLineDash([])
            ctx.beginPath(); roundedRect(ctx, left - 3, rowY + 1, w, 20, 3)
            if (item.bold) { ctx.fillStyle = IMAGE.surface; ctx.fill() }
            ctx.stroke()
          }
          if (item.swatch) {
            ctx.fillStyle = item.swatch
            if (item.chip) { ctx.beginPath(); ctx.arc(left + 6, rowY + 11, 4, 0, Math.PI * 2); ctx.fill() }
            else ctx.fillRect(left, rowY + 5, 12, 12)
          }
          if (item.line) {
            ctx.strokeStyle = item.color ?? IMAGE.muted
            if (item.width) ctx.lineWidth = item.width
            ctx.setLineDash(item.dash ? (Array.isArray(item.dash) ? item.dash : item.dash.split(' ').map(Number)) : item.line === 'dashed' ? [4, 3] : [])
            ctx.beginPath(); ctx.moveTo(left, rowY + 11); ctx.lineTo(left + (item.sampleWidth ?? 18), rowY + 11); ctx.stroke(); ctx.setLineDash([])
          }
          ctx.fillStyle = item.bold ? IMAGE.ink : IMAGE.muted
          ctx.font = item.bold ? 'bold 12px sans-serif' : '12px sans-serif'
          lines.forEach((line, i) => ctx.fillText(line, left + symbol, rowY + 11 + i * 16, width - 20 - symbol))
        })
        x += w + 12
        if (lines.length > 1) { y += (lines.length - 1) * 16; x = width }
      }
      if (block.items?.length) height = y + 26
    }
    return { height, draw(ctx, x = 0, y = 0) {
      ctx.save(); ctx.translate(x, y); ctx.textAlign = 'left'; ctx.font = '12px sans-serif'; ctx.fillStyle = IMAGE.muted
      draws.forEach(draw => draw(ctx)); ctx.restore()
    } }
  }
  return { above: layout([...blocks.filter(block => block.kind === 'summary'), ...blocks.filter(block => block.kind === 'legend')]), below: layout(blocks.filter(block => block.kind === 'footnote')) }
}

export const imageContext = spec => (spec.context ?? []).filter(block => !block.imageHidden && !(block.kind === 'summary' && block.text && spec.qualifier?.includes(block.text)))

export function drawTiles(ctx, tiles, width) {
  tiles?.forEach((tile, i) => {
    const w = width / tiles.length
    ctx.font = '12px sans-serif'
    ctx.fillStyle = IMAGE.surface
    ctx.fillRect(i * w + 1, 0, w - 2, 72)
    ctx.textAlign = 'left'
    ctx.fillStyle = IMAGE.muted
    ctx.fillText(tile.label, i * w + 10, 15)
    ctx.font = 'bold 22px sans-serif'
    ctx.fillStyle = IMAGE.ink
    ctx.fillText(tile.value ?? '—', i * w + 10, 38)
    ctx.font = '12px sans-serif'
    ctx.fillStyle = IMAGE.muted
    ctx.fillText(tile.note ?? '', i * w + 10, 59)
  })
}

export async function layoutTable(spec, ctx) {
  spec = { ...spec, cols: spec.cols.filter(col => !col.imageHidden).map(col => ({ ...col, ...col.image })) }
  const text = (col, row, i) => {
    const value = col.value?.(row, i)
    if (!col.keepText && col.value && (value == null || (typeof value === 'number' && !Number.isFinite(value)))) return '—'
    const result = col.text?.(row, i)
    return result == null || result === '' || /^(NaN|null|undefined)$/.test(String(result)) ? '—' : String(result)
  }
  const logos = await Promise.all(spec.rows.map((row, i) => Promise.all(spec.cols.map(col => Promise.all((col.logos?.(row, i) ?? [col.logo?.(row, i)]).map(loadLogo))))))
  const badges = spec.rows.map((row, i) => spec.cols.map(col => col.badges?.(row, i) ?? []))
  const title = `RZS Stats — ${spec.name}`
  const footer = `${window.location.host} · ${new Date().toISOString().slice(0, 10)}`
  const widths = spec.cols.map((col, c) => {
    ctx.font = 'bold 12px sans-serif'
    let width = ctx.measureText(col.label).width
    ctx.font = '12px sans-serif'
    spec.rows.forEach((row, i) => { ctx.font = `${col.weight?.(row, i) === 'bold' ? 'bold ' : ''}12px sans-serif`; width = Math.max(width, ctx.measureText(text(col, row, i)).width + logos[i][c].filter(Boolean).length * 26 + badgesWidth(ctx, badges[i][c])) })
    return Math.max(Math.ceil(width) + 20, col.winShare ? 100 : col.bar || col.stack || col.meter || col.chance ? (col.barWidth ?? 140) + 20 : col.form ? 110 : col.pill ? width + 36 : 0)
  })
  const spare = (spec.minWidth ?? 0) - widths.reduce((sum, value) => sum + value, 0)
  if (spare > 0) widths.forEach((value, i) => { widths[i] = value + spare / widths.length })
  ctx.font = 'bold 18px sans-serif'
  let width = Math.max(widths.reduce((sum, value) => sum + value, 0), ctx.measureText(title).width + 20)
  ctx.font = '12px sans-serif'
  width = Math.ceil(Math.max(width, ctx.measureText(footer).width + 20))
  let groupX = 0
  for (let start = 0; start < spec.cols.length;) {
    let end = start + 1
    while (end < spec.cols.length && spec.cols[end].group === spec.cols[start].group) end++
    const span = widths.slice(start, end).reduce((sum, w) => sum + w, 0)
    const needed = ctx.measureText(spec.cols[start].group ?? '').width + 20
    if (needed > span) widths[end - 1] += needed - span
    groupX += widths.slice(start, end).reduce((sum, w) => sum + w, 0)
    start = end
  }
  width = Math.max(width, groupX)
  const grouped = spec.cols.some(col => col.group)
  ctx.font = '12px sans-serif'
  const context = layoutContext(ctx, imageContext(spec), width)
  const legendTop = spec.tiles?.length ? 82 : 0
  const groupY = legendTop + context.above.height
  const headerY = groupY + (grouped ? 26 : 0)
  const bodyY = headerY + 26
  const bottomY = bodyY + spec.rows.length * 24
  const height = bottomY + context.below.height
  return { width, height, draw(ctx, offsetX = 0, offsetY = 0) {
    ctx.save()
    ctx.translate(offsetX, offsetY)
    ctx.textBaseline = 'middle'
    ctx.font = '12px sans-serif'
    drawTiles(ctx, spec.tiles, width)
    context.above.draw(ctx, 0, legendTop)
    context.below.draw(ctx, 0, bottomY)
    if (grouped) {
      let x = 0
      for (let start = 0; start < spec.cols.length;) {
        let end = start + 1
        while (end < spec.cols.length && spec.cols[end].group === spec.cols[start].group) end++
        const spanWidth = widths.slice(start, end).reduce((sum, value) => sum + value, 0)
        ctx.fillStyle = IMAGE.line
        ctx.fillRect(x, groupY, spanWidth, 1)
        ctx.fillRect(x, groupY, 1, 26)
        ctx.fillRect(x + spanWidth - 1, groupY, 1, 26)
        ctx.fillStyle = IMAGE.muted
        ctx.textAlign = 'center'
        ctx.fillText(spec.cols[start].group ?? '', x + spanWidth / 2, groupY + 13)
        x += spanWidth
        start = end
      }
    }

    const drawCells = (y, row, rowIndex) => {
      let x = 0
      spec.cols.forEach((col, i) => {
        const color = rowIndex == null ? undefined : col.color?.(row, rowIndex)
        if (color) {
          ctx.fillStyle = color
          ctx.fillRect(x, y, widths[i], 24)
        }
        const bar = rowIndex == null ? null : col.bar?.(row, rowIndex)
        if (bar) {
          const center = x + widths[i] / 2
          const extent = bar.max > 0 ? Math.min(Math.abs(bar.value) / bar.max, 1) * (widths[i] - 20) / 2 : 0
          ctx.fillStyle = IMAGE.line
          ctx.fillRect(center, y + 4, 1, 16)
          ctx.fillStyle = bar.color
          ctx.fillRect(bar.value >= 0 ? center : center - extent, y + 6, extent, 12)
        }
        const cellLogos = rowIndex == null ? [] : logos[rowIndex][i].filter(Boolean)
        const content = rowIndex == null ? col.label : text(col, row, rowIndex)
        ctx.textAlign = col.align ?? (col.value ? 'right' : 'left')
        ctx.font = `${rowIndex == null || col.weight?.(row, rowIndex) === 'bold' ? 'bold ' : ''}12px sans-serif`
        const textWidth = ctx.measureText(content).width
        const cellBadges = rowIndex == null ? [] : badges[rowIndex][i]
        const totalWidth = textWidth + cellLogos.length * 26 + badgesWidth(ctx, cellBadges)
        let left = x + (ctx.textAlign === 'right' ? widths[i] - 10 - totalWidth : ctx.textAlign === 'center' ? (widths[i] - totalWidth) / 2 : 10)
        for (const logo of cellLogos) {
          try { ctx.drawImage(logo, left, y + 2, 20, 20); left += 26 } catch {
            left += ctx.textAlign === 'right' ? 26 : ctx.textAlign === 'center' ? 13 : 0
          }
        }
        ctx.fillStyle = rowIndex != null && (col.tone || col.textColor) ? IMAGE[(col.tone ?? col.textColor)(row, rowIndex)] : spec.rowMuted?.(row, rowIndex) ? IMAGE.muted : IMAGE.ink
        const textX = left + (ctx.textAlign === 'right' ? textWidth : ctx.textAlign === 'center' ? textWidth / 2 : 0)
        const visual = rowIndex != null && drawCellVisual(ctx, col, row, rowIndex, x + 10, y, widths[i] - 20, content)
        if (!visual && (rowIndex == null || bar?.text !== false)) ctx.fillText(content, textX, y + (rowIndex == null ? 13 : 12))
        let badgeX = left + textWidth + 6
        cellBadges.forEach(badge => { drawBadge(ctx, badge, badgeX, y); badgeX += badgeWidth(ctx, badge) + 4 })
        x += widths[i]
      })
      ctx.fillStyle = IMAGE.line
      ctx.fillRect(0, y + (rowIndex == null ? 25 : 23), width, 1)
    }
    ctx.font = 'bold 12px sans-serif'
    drawCells(headerY)
    ctx.font = '12px sans-serif'
    spec.rows.forEach((row, i) => {
      const y = bodyY + i * 24
      ctx.fillStyle = i % 2 ? IMAGE.surface : IMAGE.bg
      ctx.fillRect(0, y, width, 24)
      drawCells(y, row, i)
      const accent = spec.rowAccent?.(row, i)
      if (accent) {
        ctx.fillStyle = accent
        ctx.fillRect(0, y, 4, 23)
      }
    })
    ctx.restore()
  } }
}

export function drawCellVisual(ctx, col, row, i, x, y, width, content) {
  const stack = col.stack?.(row, i)
  if (col.stack && !stack?.length) return true
  if (stack?.length) {
    let left = x
    for (const part of stack) {
      ctx.fillStyle = part.color
      const extent = Math.max(0, Math.min(1, part.value)) * (col.barWidth ?? 140)
      ctx.fillRect(left, y + 6, extent, 12)
      left += extent
    }
    if (stack.text !== false && col.text) { ctx.fillStyle = IMAGE.ink; ctx.fillText(content, x, y + 12) }
    return true
  }
  const share = col.winShare?.(row, i)
  if (share) {
    ctx.save()
    ctx.beginPath()
    roundedRect(ctx, x, y + 8, 80, 8, 4)
    ctx.clip()
    ctx.fillStyle = IMAGE.bad
    ctx.globalAlpha = 0.5
    ctx.fillRect(x, y + 8, 80, 8)
    ctx.fillStyle = IMAGE.good
    ctx.globalAlpha = 0.8
    ctx.fillRect(x, y + 8, 80 * share.wins, 8)
    ctx.fillStyle = IMAGE.muted
    ctx.globalAlpha = 0.6
    ctx.fillRect(x + 80 * share.wins, y + 8, 80 * share.ties, 8)
    ctx.restore()
    return true
  }
  const meter = col.meter?.(row, i)
  const chance = col.chance?.(row, i)
  if (Number.isFinite(meter) || Number.isFinite(chance)) {
    const p = Math.min(1, Math.max(0, meter != null ? meter / 100 : chance))
    const trackWidth = meter != null ? width - 28 : width - 42
    const left = x + (meter != null ? 14 : 0)
    ctx.fillStyle = IMAGE.line
    ctx.fillRect(left, y + 9, trackWidth, 6)
    ctx.fillStyle = meter != null ? goodBadColor(meter, [0, 100]) ?? IMAGE.line : p >= 0.5 ? IMAGE.good : IMAGE.bad
    ctx.fillRect(left, y + 9, trackWidth * p, 6)
    ctx.fillStyle = IMAGE.muted
    for (const tick of meter != null ? [0.25, 0.5, 0.75] : [0.5]) ctx.fillRect(left + tick * trackWidth, y + 6, 1, 12)
    ctx.textAlign = 'center'
    if (meter != null) {
      ctx.beginPath()
      ctx.arc(left + trackWidth * p, y + 12, 11, 0, Math.PI * 2)
      ctx.fillStyle = IMAGE.bg
      ctx.fill()
      ctx.fillStyle = goodBadColor(meter, [0, 100]) ?? IMAGE.line
      ctx.fill()
      ctx.fillStyle = IMAGE.ink
      ctx.fillText(String(meter), left + trackWidth * p, y + 12)
    } else {
      ctx.fillStyle = IMAGE.ink
      ctx.fillText(content, x + width - 17, y + 12)
    }
    return true
  }
  if (col.pill?.(row, i)) {
    ctx.strokeStyle = IMAGE.line
    ctx.strokeRect(x - 3, y + 3, width + 6, 18)
    ctx.textAlign = 'center'
    ctx.fillStyle = IMAGE.muted
    ctx.fillText(content, x + width / 2, y + 12)
    return true
  }
  const form = col.form?.(row, i)
  if (form?.length) {
    Array.from(form).forEach((result, j) => {
      ctx.fillStyle = result === 'W' ? IMAGE.good : result === 'L' ? IMAGE.bad : IMAGE.muted
      ctx.fillRect(x + j * 18, y + 4, 15, 16)
      ctx.fillStyle = IMAGE.bg
      ctx.textAlign = 'center'
      ctx.fillText(result, x + j * 18 + 7.5, y + 12)
    })
    return true
  }
  return false
}

export async function drawTable(spec) {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas context unavailable')
  const table = await layoutTable(spec, ctx)
  const frame = imageFrame({ ...spec, context: undefined }, table.width, table.height, canvas)
  if (!frame) return null
  table.draw(frame.ctx, 0, frame.top)
  return frame.finish()
}

export async function drawPanel(spec) {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas context unavailable')
  const panel = await spec.image.draw(ctx, spec.image.width ?? 900)
  const width = Math.max(spec.image.width ?? 900, Math.ceil(panel.width ?? 0))
  const context = layoutContext(ctx, imageContext(spec), width)
  const frame = imageFrame({ ...spec, context: undefined }, width, panel.height + context.above.height + context.below.height, canvas)
  if (!frame) return null
  ctx.save()
  context.above.draw(ctx, 0, frame.top)
  context.below.draw(ctx, 0, frame.top + context.above.height + panel.height)
  ctx.translate(0, frame.top + context.above.height)
  await panel.draw(ctx)
  ctx.restore()
  return frame.finish()
}

export function copyImage(spec) {
  const blob = (spec.image ? drawPanel(spec) : drawTable(spec)).then(canvas => canvas ? new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('PNG encoding failed')), 'image/png')) : null)
  return copyPng(spec, blob)
}

export async function copyPng(spec, blob) {
  let failed = false
  const blobPromise = Promise.resolve(blob).catch(() => { failed = true; return null })
  try {
    if (window.ClipboardItem && navigator.clipboard?.write) {
      try {
        // Safari drops the click's clipboard permission across an await, so write() is the first async step.
        await navigator.clipboard.write([new window.ClipboardItem({ 'image/png': blobPromise })])
        return await blobPromise ? 'copied' : failed ? 'failed' : 'toobig'
      } catch {
        // fall through to the download
      }
    }
    const result = await blobPromise
    if (!result) return failed ? 'failed' : 'toobig'
    downloadBlob(result, `${fileStem(spec)}.png`)
    return 'downloaded'
  } catch {
    return 'failed'
  }
}
