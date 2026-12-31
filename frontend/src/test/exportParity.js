import { toRows, csvText, aiText, buildWorkbook, contextRows, numberFormat } from '../utils/exportTable'
import { layoutTable, layoutContext, imageContext } from '../utils/tableImage'
import { CLINCH_PATHS } from '../utils/clinchMarks'

export function recordingCanvas() {
  const log = []
  const states = []
  let offset = [0, 0]
  let path = []
  let dash = []
  const ctx = {
    log, font: '', fillStyle: '', textAlign: 'left', globalAlpha: 1, lineWidth: 1,
    measureText: text => ({ width: String(text).length * 7 }),
    fillText(text, x, y) { log.push({ type: 'text', text: String(text), x: x + offset[0], y: y + offset[1], color: this.fillStyle, font: this.font }) },
    fillRect(x, y, width, height) { log.push({ type: 'rect', color: this.fillStyle, x: x + offset[0], y: y + offset[1], width, height }) },
    fill(path) { if (path) log.push({ type: 'mark', path: path.d }) },
    stroke(shape) { if (shape) log.push({ type: 'mark', path: shape.d }); else log.push({ type: 'stroke', path: [...path], color: this.strokeStyle, dash: [...dash], alpha: this.globalAlpha, width: this.lineWidth }) },
    drawImage(...args) { log.push({ type: 'logo', args }) },
    save() { states.push({ font: this.font, fillStyle: this.fillStyle, strokeStyle: this.strokeStyle, textAlign: this.textAlign, globalAlpha: this.globalAlpha, lineWidth: this.lineWidth, dash: [...dash], offset: [...offset] }) },
    restore() { const state = states.pop(); if (state) { offset = state.offset; dash = state.dash; const { offset: savedOffset, dash: savedDash, ...styles } = state; Object.assign(this, styles) } },
    translate(x, y) { offset = [offset[0] + x, offset[1] + y] },
    createLinearGradient() { return { addColorStop() {} } },
    scale() {}, rotate() {}, beginPath() { path = [] }, closePath() {},
    roundRect() {}, clip() {}, arc() {},
    moveTo(x, y) { path.push({ op: 'move', x: x + offset[0], y: y + offset[1] }) },
    lineTo(x, y) { path.push({ op: 'line', x: x + offset[0], y: y + offset[1] }) },
    bezierCurveTo(x1, y1, x2, y2, x, y) { path.push({ op: 'curve', x1: x1 + offset[0], y1: y1 + offset[1], x2: x2 + offset[0], y2: y2 + offset[1], x: x + offset[0], y: y + offset[1] }) },
    setLineDash(value) { dash = [...value] }, strokeRect() {},
  }
  return ctx
}

const normalize = text => text.replace(/\s+/g, ' ').trim()
const numeric = text => /^(?:[↑↓]\s*)?[<>]?[+−-]?(?:\d+(?:\.\d+)?|\.\d+)(?:%| pp| points| pts)?$/.test(text)
function matches(screen, value) {
  if (normalize(String(value)) === screen) return true
  if (/^Week \d+$/.test(screen) && Number.isFinite(Number(value))) return Number(screen.slice(5)) === Number(value)
  if (!numeric(screen)) return normalize(String(value)).includes(screen)
  const percent = screen.endsWith('%')
  const raw = screen.replace(/ (?:pp|points|pts)$/, '').replace('↑ ', '+').replace('↓ ', '-').replace(/[<>%]/g, '').replace('−', '-')
  const number = Number(raw) / (percent ? 100 : 1)
  if (String(value).trim() === '') return false
  const candidate = Number(value)
  if (!Number.isFinite(candidate)) return false
  if (screen.startsWith('>')) return candidate >= number
  if (screen.startsWith('<')) return candidate <= number
  const precision = (raw.split('.')[1]?.length ?? 0) + (percent ? 2 : 0)
  return Math.abs(candidate - number) <= 0.5 * 10 ** -precision + 1e-12
}
const excluded = 'button,[role="button"],input,select,option,label,[role="tablist"],[role="tab"],[data-export-menu],[role="dialog"][aria-label$=" guide"],[hidden],[aria-hidden="true"]'
function tokens(element) {
  const copy = element.cloneNode(true)
  copy.querySelectorAll(excluded).forEach(node => node.remove())
  const accessible = [...element.querySelectorAll('.sr-only')].map(node => normalize(node.textContent)).filter(Boolean)
  copy.querySelectorAll('.sr-only').forEach(node => node.remove())
  const badges = [...element.querySelectorAll('[aria-label]')].map(node => node.getAttribute('aria-label')).filter(text => /^(Clinched|Eliminated)/.test(text))
  return [normalize(copy.textContent), ...accessible, ...badges].filter(text => text && text !== '—')
}

export function rowsScope(elements, adapt = text => [text]) {
  const root = document.createElement('div')
  const table = document.createElement('table')
  const parts = node => {
    if (node.nodeType !== 3 && node.children.length) return [...node.childNodes].flatMap(parts)
    const display = normalize(node.textContent)
    return adapt(display).filter(Boolean).map(text => ({ text, display }))
  }
  for (const element of elements) {
    const copy = element.cloneNode(true)
    copy.querySelectorAll('[hidden],[aria-hidden="true"],img,button,[data-export-menu]').forEach(node => node.remove())
    const tr = document.createElement('tr')
    for (const { text, display } of parts(copy)) {
      const td = document.createElement('td')
      td.textContent = text
      if (text !== display) td.dataset.exportDisplay = display
      tr.append(td)
    }
    table.append(tr)
  }
  root.append(table)
  return root
}

export function semanticExportScope(source, adapt = text => [text], headers = {}) {
  const root = source.cloneNode(true)
  root.querySelectorAll('[hidden],[aria-hidden="true"],img,button,[data-export-menu]').forEach(node => node.remove())
  root.querySelectorAll('[role="button"]').forEach(node => node.removeAttribute('role'))
  const parts = node => {
    if (node.nodeType !== 3 && node.children.length) return [...node.childNodes].flatMap(parts)
    const display = normalize(node.textContent)
    const element = node.nodeType === 3 ? node.parentElement : node
    const color = element.closest('td')?.style.backgroundColor
    const alias = element.closest('[data-export-display]')?.dataset.exportDisplay
    return adapt(display).filter(Boolean).map(text => ({ text, display: alias ?? display, color }))
  }
  const row = node => {
    const tr = document.createElement('tr')
    for (const { text, display, color } of parts(node)) {
      const td = document.createElement('td')
      td.textContent = text
      if (color) td.style.backgroundColor = color
      if (text !== display) td.dataset.exportDisplay = display
      tr.append(td)
    }
    return tr
  }
  for (const tr of root.querySelectorAll('tbody tr')) tr.replaceChildren(...row(tr).childNodes)
  const table = document.createElement('table')
  for (const node of root.querySelectorAll('li,dl > div')) {
    table.append(row(node))
    node.remove()
  }
  root.append(table)
  for (const node of [...root.querySelectorAll('span,figcaption')]) {
    if (node.closest('table,p,caption,h1,h2,h3,h4,h5,h6,a') || (node.children.length && !node.classList.contains('th'))) continue
    const text = normalize(node.textContent)
    if (!text) continue
    if (node.classList.contains('th') || headers[text]) {
      const tr = document.createElement('tr')
      for (const label of headers[text] ?? [text]) {
        const th = document.createElement('th')
        th.textContent = label
        if (label !== text) th.dataset.exportDisplay = text
        tr.append(th)
      }
      table.append(tr)
      node.remove()
    } else {
      const p = document.createElement('p')
      p.textContent = text
      node.replaceWith(p)
    }
  }
  return root
}

const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const hasWord = (text, token) => new RegExp(`(^|[\\s·(–])${escapeRegExp(token)}($|[\\s·),;:–])`).test(text)

export function expectExportParity({ surface, container, spec, scope = container, ignore = [], rowless, partial }) {
  if (typeof surface !== 'string') throw new Error('Export parity requires a surface string')
  for (const [name, reason] of [['rowless', rowless], ['partial', partial]]) if (reason !== undefined && !String(reason).trim()) throw new Error(`Export parity ${name} requires a reason`)
  for (const entry of ignore) if (!entry.reason?.trim()) throw new Error('Export parity ignore requires a reason')
  const ignored = text => ignore.some(({ pattern }) => typeof pattern === 'string' ? text === pattern : (pattern.lastIndex = 0, pattern.test(text)))
  const root = typeof scope === 'string' ? container.querySelector(scope) : scope
  if (!root) throw new Error('Export parity scope is missing')
  const failures = []
  const rows = toRows(spec).slice(1)
  const cells = [...root.querySelectorAll('tr')].map(row => [...row.querySelectorAll('td')]).filter(row => row.length)
  const allTokens = []
  const headings = [...toRows(spec).flat(), ...spec.cols.map(col => col.group ?? ''), ...(spec.guide ?? []).map(col => col.label)]
  for (const th of root.querySelectorAll('th')) {
    for (const token of tokens(th).filter(text => !ignored(text))) {
      if (!headings.some(heading => matches(token, heading))) failures.push(`header: ${token}`)
      allTokens.push(token)
    }
  }
  for (const node of root.querySelectorAll('[aria-label]')) {
    const label = node.getAttribute('aria-label')
    if (/^(Clinched|Eliminated)/.test(label) && !ignored(label) && !spec.rows.some((row, i) => spec.cols.some(col => col.badges?.(row, i).some(badge => badge.text === label)))) failures.push(`badge: ${label}`)
  }
  if (!rowless && spec.rows.length > 0 && cells.length === 0) failures.push(`no rendered rows were found to compare with ${spec.rows.length} exported rows (scope the check to the rows, or pass rowless with a reason)`)
  if (!partial && !rowless && cells.length > 0 && cells.length !== spec.rows.length) failures.push(`rendered ${cells.length} rows but the export has ${spec.rows.length} (pass partial with a reason when the page intentionally shows a different count)`)
  cells.forEach((row, rowIndex) => {
    const wanted = row.flatMap(tokens).filter(text => !ignored(text))
    allTokens.push(...wanted)
    const match = rows.findIndex(values => wanted.every(token => values.some(value => matches(token, value))))
    if (match < 0) failures.push(`row ${rowIndex + 1}: ${wanted.join(' | ')}`)
    for (const token of wanted.filter(numeric)) {
      if (match >= 0 && !spec.cols.some((col, i) => col.value && numberFormat(col, spec.rows[match], match) && matches(token, rows[match][i]))) failures.push(`numeric column value + z: ${token}`)
    }
  })
  if ([...root.querySelectorAll('td')].some(td => td.style.backgroundColor) && !spec.cols.some(col => col.color)) failures.push('cell background requires a color hook')
  const blocks = [...root.querySelectorAll('p,caption,li,[aria-label*="key"] > span,[aria-label*="legend"] > span')].filter(node => !node.closest(`table,${excluded}`)).flatMap(tokens).filter(text => !ignored(text))
  const context = contextRows(spec).map(([, text]) => text).join(' ')
  const guide = (spec.guide ?? []).map(col => `${col.label} ${col.desc}`).join(' ')
  const ai = aiText({ ...spec, api: spec.api ?? {} })
  const workbook = buildWorkbook(spec)
  const notes = Object.values(workbook.Sheets.Notes ?? {}).map(cell => cell.v ?? '').join(' ')
  for (const token of blocks) {
    if (!normalize(context + ' ' + guide).includes(token) || !normalize(ai).includes(token) || !normalize(notes).includes(token) || csvText(spec).includes(token)) failures.push(`context: ${token}`)
  }
  if (failures.length) throw new Error(`Export parity missing tokens:\n${failures.join('\n')}`)
  return (async () => {
    const ctx = recordingCanvas()
    const previous = globalThis.Path2D
    if (!previous) globalThis.Path2D = class { constructor(d) { this.d = d } }
    try {
      if (spec.image) {
        const width = spec.image.width ?? 900
        const panel = await spec.image.draw(ctx, width)
        const context = layoutContext(ctx, imageContext(spec), width)
        context.above.draw(ctx)
        await panel.draw(ctx)
        context.below.draw(ctx)
      } else {
        const table = await layoutTable(spec.imageSpec ?? spec, ctx)
        table.draw(ctx)
      }
      const drawn = [spec.qualifier, ...ctx.log.filter(call => call.type === 'text').map(call => call.text)].filter(Boolean)
      const markTexts = spec.rows.flatMap((row, i) => spec.cols.flatMap(col => (col.badges?.(row, i) ?? []).filter(badge => badge.kind === 'mark' && CLINCH_PATHS[badge.goal][badge.state].every(path => ctx.log.some(call => call.type === 'mark' && call.path === path.d))).map(badge => badge.text)))
      const aliases = new Map([...root.querySelectorAll('[data-export-display]')].map(node => [normalize(node.textContent), node.dataset.exportDisplay]))
      const missing = [...allTokens, ...blocks].filter(token => !drawn.some(value => matches(token, value) || (aliases.has(token) && matches(aliases.get(token), value))) && !hasWord(normalize(drawn.join(' ')), token) && !(aliases.has(token) && hasWord(normalize(drawn.join(' ')), aliases.get(token))) && !markTexts.includes(token))
      if (missing.length) throw new Error(`PNG missing tokens: ${missing.join(' | ')}`)
    } finally { if (!previous) delete globalThis.Path2D }
  })()
}
