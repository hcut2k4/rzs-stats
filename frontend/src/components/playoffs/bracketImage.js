import { IMAGE, roundedRect, drawMark } from '../../utils/tableImage'
import { loadImage, teamLogoUrl, leagueLogoUrl } from '../../utils/teamLogo'
import { recordText } from '../../utils/teamProfile'
import { BRACKET_ROUNDS } from './bracketUtils'

const ROUND_KEYS = ['WILD_CARD', 'DIVISIONAL', 'CONFERENCE']
const CARD = { WILD_CARD: [64, 40, 18], DIVISIONAL: [84, 48, 21], CONFERENCE: [100, 52, 24], SUPER_BOWL: [116, 64, 28] }
const ROUND_WIDTH = [0.92, 1, 1.08]
const GAP = 6
const MATCH_GAP = 20
const DISPLAY = '"Barlow Condensed", "Arial Narrow", sans-serif'
const SANS = 'Inter, sans-serif'
const TROPHY = '/img/lombardi-trophy.png'

const slotsOf = match => [match.home, match.away]
const winnerIndex = match => match.final && match.homeScore !== match.awayScore ? (match.homeScore > match.awayScore ? 0 : 1) : null

function chip(ctx, text, x, y, align, tone = 'muted') {
  ctx.save()
  ctx.font = `600 10px ${SANS}`
  const width = ctx.measureText(text).width + 8
  const left = align === 'right' ? x - width : x
  ctx.fillStyle = IMAGE.surface
  ctx.strokeStyle = IMAGE.line
  ctx.lineWidth = 1
  ctx.beginPath()
  roundedRect(ctx, left, y, width, 15, 3)
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = IMAGE[tone]
  ctx.textAlign = 'left'
  ctx.fillText(text, left + 4, y + 8)
  ctx.restore()
  return width
}

function tipIcon(ctx, x, y) {
  ctx.save()
  ctx.strokeStyle = IMAGE.ink
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.arc(x + 7, y, 6.5, 0, Math.PI * 2)
  ctx.stroke()
  ctx.font = `600 9px ${SANS}`
  ctx.textAlign = 'center'
  ctx.fillStyle = IMAGE.ink
  ctx.fillText('i', x + 7, y + 0.5)
  ctx.restore()
  return 14
}

function drawCard(ctx, { slot, match, index, x, y, width, height, size, mirrored, images, options }) {
  const [, logoSize, textSize] = size
  ctx.save()
  ctx.lineWidth = 1
  if (!slot.team) {
    ctx.setLineDash([4, 3])
    ctx.strokeStyle = IMAGE.line
    ctx.beginPath()
    roundedRect(ctx, x + 0.5, y + 0.5, width - 1, height - 1, 3)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.font = `12px ${SANS}`
    ctx.fillStyle = IMAGE.muted
    ctx.textAlign = 'center'
    ctx.fillText(slot.label.split(' · ')[0], x + width / 2, y + height / 2, width - 12)
    ctx.restore()
    return
  }
  const won = winnerIndex(match) === index
  const lost = winnerIndex(match) === 1 - index
  ctx.fillStyle = lost ? IMAGE.surface : IMAGE.bg
  ctx.strokeStyle = won ? '#94a3b8' : IMAGE.line
  ctx.beginPath()
  roundedRect(ctx, x + 0.5, y + 0.5, width - 1, height - 1, 3)
  ctx.fill()
  ctx.stroke()
  if (won) {
    ctx.fillStyle = IMAGE.accent
    ctx.fillRect(mirrored ? x : x + width - 3, y, 3, height)
  }
  const outer = mirrored ? x + width : x
  const dir = mirrored ? -1 : 1
  ctx.font = `600 11px ${SANS}`
  ctx.fillStyle = IMAGE.muted
  ctx.textAlign = mirrored ? 'right' : 'left'
  ctx.fillText(`${slot.seed ?? '—'}${slot.seedSource === 'inferred' ? '*' : ''}`, outer + dir * 6, y + 9)
  const logo = images.get(slot.team.abbrName)
  const logoX = mirrored ? x + width - 16 - logoSize : x + 16
  if (logo) {
    ctx.save()
    if (lost) ctx.globalAlpha = 0.35
    ctx.drawImage(logo, logoX, y + (height - logoSize) / 2, logoSize, logoSize)
    ctx.restore()
  }
  const textEdge = mirrored ? logoX - 8 : logoX + logoSize + 8
  const align = mirrored ? 'right' : 'left'
  const eyebrow = slot.seed === 1 && match.round === 'DIVISIONAL' ? 'Bye' : won && match.round === 'SUPER_BOWL' ? 'Champion' : null
  const marks = options.changes[slot.team.teamId] ?? []
  const clinch = options.marks(slot)
  const lines = (eyebrow ? 12 : 0) + textSize + 16 + (slot.dependsOnScores ? 18 : 0) + (marks.length ? 18 : 0)
  let line = y + (height - lines) / 2
  ctx.textAlign = align
  if (eyebrow) {
    ctx.font = `600 10px ${SANS}`
    ctx.fillStyle = IMAGE.accent
    ctx.fillText(eyebrow.toUpperCase(), textEdge, line + 5)
    line += 12
  }
  ctx.font = `bold ${textSize}px ${DISPLAY}`
  ctx.fillStyle = IMAGE.ink
  ctx.fillText(slot.team.abbrName, textEdge, line + textSize / 2)
  line += textSize + 2
  ctx.font = `11px ${SANS}`
  ctx.fillStyle = IMAGE.muted
  let cursor = textEdge
  const record = slot.wins == null ? '' : recordText(slot)
  if (record) {
    ctx.fillText(record, cursor, line + 7)
    cursor += dir * (ctx.measureText(record).width + 4)
  }
  for (const mark of clinch) {
    drawMark(ctx, mark, mirrored ? cursor - 14 : cursor, line)
    cursor += dir * 16
  }
  if (slot.reasons?.length) tipIcon(ctx, mirrored ? cursor - 14 : cursor, line + 7)
  line += 16
  for (const items of [slot.dependsOnScores ? ['Depends on scores'] : [], marks].filter(row => row.length)) {
    let left = textEdge
    for (const item of items) left += dir * (chip(ctx, item, left, line + 2, align) + 4)
    line += 18
  }
  if (match.final) {
    ctx.font = `bold ${textSize}px ${DISPLAY}`
    ctx.fillStyle = lost ? IMAGE.muted : IMAGE.ink
    ctx.textAlign = mirrored ? 'left' : 'right'
    ctx.fillText(String(index ? match.awayScore : match.homeScore), mirrored ? x + 10 : x + width - 10, y + height / 2)
  }
  ctx.restore()
}

function vsChip(ctx, x, y, mirrored, width) {
  const cx = mirrored ? x + 20 : x + width - 20
  ctx.save()
  ctx.fillStyle = IMAGE.surface
  ctx.strokeStyle = IMAGE.line
  ctx.beginPath()
  ctx.arc(cx, y, 12, 0, Math.PI * 2)
  ctx.fill()
  ctx.stroke()
  ctx.font = `bold 11px ${DISPLAY}`
  ctx.fillStyle = IMAGE.muted
  ctx.textAlign = 'center'
  ctx.fillText('VS', cx, y + 0.5)
  ctx.restore()
}

export async function bracketPanel(ctx, width, models, options) {
  const sb = models.find(m => m.conference === 'AFC')?.superBowl ?? models[0]?.superBowl
  const teams = models.flatMap(m => [...m.rounds.flat(), sb].flatMap(slotsOf)).filter(s => s?.team).map(s => s.team.abbrName)
  const images = new Map()
  await Promise.all([...new Set(teams)].map(async abbr => images.set(abbr, await loadImage(teamLogoUrl(abbr)))))
  const [nfl, afc, nfc, trophy] = await Promise.all([leagueLogoUrl('NFL'), leagueLogoUrl('AFC'), leagueLogoUrl('NFC'), TROPHY].map(loadImage))
  const marksImages = { NFL: nfl, AFC: afc, NFC: nfc }
  const extra = options.scenario ? 18 : 0
  const height = key => CARD[key][0] + (key === 'SUPER_BOWL' ? 0 : extra)
  const inner = width - 20
  const fr = (inner - 48) / 7.25
  const body = 3 * (2 * height('WILD_CARD') + GAP) + 2 * MATCH_GAP
  const titleTop = 8, labelTop = 52, bodyTop = 112
  const side = 3 * fr
  const unit = (side - 24) / 3
  const columns = mirrored => {
    const widths = (mirrored ? [...ROUND_WIDTH].reverse() : ROUND_WIDTH).map(f => unit * f)
    const order = mirrored ? [2, 1, 0] : [0, 1, 2]
    let left = mirrored ? side + 1.25 * fr + 48 : 0
    return order.map((round, i) => {
      const column = { round, x: left, width: widths[i] }
      left += widths[i] + 12
      return column
    })
  }
  return {
    width,
    height: bodyTop + body + 16,
    draw(ctx) {
      ctx.save()
      ctx.translate(10, 0)
      ctx.textBaseline = 'middle'
      models.forEach((model, index) => {
        const mirrored = index === 1
        const cols = columns(mirrored)
        const sideLeft = mirrored ? side + 1.25 * fr + 48 : 0
        ctx.font = `bold 24px ${DISPLAY}`
        ctx.fillStyle = IMAGE.ink
        ctx.textAlign = 'left'
        const titleWidth = ctx.measureText(model.conference).width + 40
        const titleLeft = sideLeft + (side - titleWidth) / 2
        if (marksImages[model.conference]) ctx.drawImage(marksImages[model.conference], titleLeft, titleTop, 32, 32)
        ctx.fillText(model.conference, titleLeft + 40, titleTop + 17)
        for (const col of cols) {
          const key = ROUND_KEYS[col.round]
          const championship = col.round === 2
          const mark = championship ? marksImages[model.conference] : marksImages.NFL
          const size = championship ? 28 : 26
          if (mark) ctx.drawImage(mark, col.x + col.width / 2 - size / 2, labelTop, size, size)
          ctx.font = `600 11px ${SANS}`
          ctx.fillStyle = IMAGE.muted
          ctx.textAlign = 'center'
          ctx.fillText((championship ? 'Championship' : BRACKET_ROUNDS[col.round].label).toUpperCase(), col.x + col.width / 2, labelTop + size + 12)
          const matches = model.rounds[col.round]
          const cardHeight = height(key)
          const matchHeight = 2 * cardHeight + GAP
          const space = (body - matches.length * matchHeight - (matches.length - 1) * MATCH_GAP) / matches.length
          matches.forEach((match, i) => {
            const top = bodyTop + space / 2 + i * (matchHeight + MATCH_GAP + space)
            slotsOf(match).forEach((slot, s) => drawCard(ctx, { slot, match, index: s, x: col.x, y: top + s * (cardHeight + GAP), width: col.width, height: cardHeight, size: CARD[key], mirrored, images, options }))
            vsChip(ctx, col.x, top + cardHeight + GAP / 2, mirrored, col.width)
          })
        }
      })
      if (sb) {
        const left = side + 24
        const panelWidth = 1.25 * fr
        ctx.fillStyle = IMAGE.surface
        ctx.strokeStyle = IMAGE.line
        ctx.beginPath()
        roundedRect(ctx, left + 0.5, bodyTop + 0.5, panelWidth - 1, body - 1, 4)
        ctx.fill()
        ctx.stroke()
        const cardHeight = height('SUPER_BOWL')
        slotsOf(sb).forEach((slot, s) => drawCard(ctx, { slot, match: sb, index: s, x: left + 12, y: s ? bodyTop + body - 16 - cardHeight : bodyTop + 16, width: panelWidth - 24, height: cardHeight, size: CARD.SUPER_BOWL, mirrored: false, images, options }))
        const middle = bodyTop + body / 2
        if (trophy) {
          const trophyHeight = 96
          const trophyWidth = trophy.width && trophy.height ? trophyHeight * trophy.width / trophy.height : 33
          ctx.drawImage(trophy, left + panelWidth / 2 - trophyWidth / 2, middle - 64, trophyWidth, trophyHeight)
        }
        ctx.font = `bold 19px ${DISPLAY}`
        ctx.fillStyle = IMAGE.ink
        ctx.textAlign = 'center'
        ctx.fillText('SUPER BOWL', left + panelWidth / 2, middle + 46)
      }
      ctx.restore()
    },
  }
}
