import { IMAGE } from './tableImage'
import { loadLogo } from './teamLogo'
import { teamColor } from './teamProfile'
import { comparison, delta, percent } from './winExpectancy'

function text(ctx, value, x, y, align = 'center', color = IMAGE.ink, font = 'bold 14px sans-serif') {
  ctx.fillStyle = color
  ctx.font = font
  ctx.textAlign = align
  ctx.fillText(value, x, y)
}

async function loadTeams(teams) {
  const logos = new Map(await Promise.all(teams.map(async t => [t.abbrName, await loadLogo(t.abbrName)])))
  return (ctx, team, x, y) => {
    const logo = logos.get(team.abbrName)
    if (logo) ctx.drawImage(logo, x - 14, y - 14, 28, 28)
    else text(ctx, team.abbrName, x, y, 'center', IMAGE.muted, 'bold 11px sans-serif')
  }
}

function grid(ctx, ticks, axis, center, half, top, bottom) {
  ticks.forEach((tick, i) => {
    const x = center - half + i * 2 * half / (ticks.length - 1)
    ctx.fillStyle = x === center ? IMAGE.muted : IMAGE.line
    ctx.fillRect(x, top, 1, bottom - top)
    text(ctx, tick, x, bottom + 12, 'center', IMAGE.muted, '12px sans-serif')
  })
  text(ctx, axis, center, bottom + 34)
}

export function weeklyImage(rows, ticks, axis, upsetLabel, selected) {
  return { draw: async (_, width) => {
    const logo = await loadTeams(rows.flatMap(g => [g.left, g.right]))
    const center = width / 2 + 68
    const half = width / 2 - 166
    const split = rows.findIndex(g => g.upset)
    const bottom = rows.length * 42 + (split < 0 ? 0 : 28)
    return { height: bottom + 52 + (selected ? 108 : 0), draw(ctx) {
      grid(ctx, ticks, axis, center, half, 0, bottom)
      if (split >= 0) {
        const y = split * 42
        ctx.fillStyle = 'rgba(29, 120, 255, 0.1)'
        ctx.fillRect(0, y, width, bottom - y)
        ctx.fillStyle = '#e7f3ff'
        ctx.fillRect(0, y, width, 28)
        ctx.strokeStyle = IMAGE.accent
        ctx.setLineDash([5, 4])
        ctx.beginPath()
        ctx.moveTo(0, y)
        ctx.lineTo(width, y)
        ctx.stroke()
        ctx.setLineDash([])
        text(ctx, upsetLabel, center, y + 15, 'center', IMAGE.accent)
      }
      rows.forEach((g, i) => {
        const y = i * 42 + 21 + (g.upset ? 28 : 0)
        const x = center - half * (1 - g.probability)
        text(ctx, g.matchup, 10, y, 'left')
        if (g.simulated) {
          ctx.strokeStyle = IMAGE.muted
          ctx.strokeRect(103, y - 9, 31, 18)
          text(ctx, 'SIM', 119, y, 'center', IMAGE.muted, 'bold 11px sans-serif')
        }
        ctx.fillStyle = g.color
        ctx.fillRect(x, y - 13, half, 26)
        text(ctx, g.score, x + half / 2, y)
        text(ctx, percent(1 - g.probability), x - 6, y, 'right')
        text(ctx, percent(g.probability), x + half + 6, y, 'left')
        logo(ctx, g.left, x - 76, y)
        logo(ctx, g.right, x + half + 76, y)
      })
      if (selected) {
        const y = bottom + 64
        text(ctx, selected.heading, width / 2, y)
        selected.stats.forEach((s, i) => {
          const line = y + 24 * (i + 1)
          text(ctx, s.label, width / 2, line, 'center', IMAGE.muted)
          text(ctx, s.away, width / 2 - 150, line)
          text(ctx, s.home, width / 2 + 150, line)
          if (s.better) text(ctx, '✓', width / 2 + (s.better > 0 ? -190 : 190), line, 'center', IMAGE.good)
        })
      }
    } }
  } }
}

export function seasonImage(rows, ticks, axis, limit) {
  return { draw: async (_, width) => {
    const logo = await loadTeams(rows.map(r => r.team))
    const center = width / 2 + 35
    const half = width / 2 - 140
    const bottom = 34 + rows.length * 36
    return { height: bottom + 78, draw(ctx) {
      function callout(label, x, y, color) {
        ctx.strokeStyle = color
        ctx.strokeRect(x - 91, y - 13, 182, 26)
        text(ctx, label, x, y, 'center', color)
      }
      callout('OVER-PERFORMING', width - 104, 16, IMAGE.good)
      callout('UNDER-PERFORMING', 104, bottom + 58, IMAGE.bad)
      grid(ctx, ticks, axis, center, half, 34, bottom)
      rows.forEach((r, i) => {
        const y = 52 + i * 36
        const length = half * r.difference / limit
        const sign = length >= 0 ? 1 : -1
        text(ctx, i + 1, 28, y, 'right', IMAGE.muted)
        text(ctx, r.team.abbrName, 36, y, 'left')
        ctx.fillStyle = teamColor(r.team.primaryColor) ?? IMAGE.accent
        ctx.fillRect(center, y - 10, length, 20)
        logo(ctx, r.team, center + length + sign * 18, y)
        text(ctx, delta(r.difference), center + length + sign * 36, y, sign > 0 ? 'left' : 'right')
        text(ctx, comparison(r), center - sign * 10, y, sign > 0 ? 'right' : 'left', IMAGE.muted, '14px sans-serif')
      })
    } }
  } }
}
