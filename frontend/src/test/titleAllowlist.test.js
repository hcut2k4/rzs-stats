import { parse } from '@babel/parser'

const sources = import.meta.glob('../{pages,components,utils}/**/*.{js,jsx}', { query: '?raw', import: 'default', eager: true })
const allowed = new Map([
  ['../components/ThemeToggle.jsx', 'button'],
  ['../components/TeamLogo.jsx', 'Link'],
  ['../components/ExportMenu.jsx', 'button'],
  ['../components/team/QbRoom.jsx', 'a'],
  ['../pages/QbPage.jsx', 'a'],
  ['../pages/EfficiencyPage.jsx', 'button'],
])

function inspect(node, visit, ancestors = []) {
  if (!node || typeof node !== 'object') return
  if (node.type === 'JSXElement') {
    visit(node, ancestors)
    ancestors = [...ancestors, node.openingElement.name.name]
  }
  for (const [key, value] of Object.entries(node)) {
    if (['loc', 'start', 'end'].includes(key)) continue
    if (Array.isArray(value)) value.forEach(child => inspect(child, visit, ancestors))
    else if (value && typeof value === 'object') inspect(value, visit, ancestors)
  }
}

it('allows native titles only at the named control surfaces across all conditional source paths', () => {
  for (const [file, source] of Object.entries(sources)) inspect(parse(source, { sourceType: 'module', plugins: ['jsx'] }), node => {
    const { name, attributes } = node.openingElement
    const native = /^[a-z]/.test(name.name) || name.name === 'Link'
    if (native && attributes.some(a => a.name?.name === 'title')) expect(allowed.get(file), `${file}:${node.loc.start.line}`).toBe(name.name)
  })
})

it('never nests interactive tips inside links, buttons or form labels', () => {
  for (const [file, source] of Object.entries(sources)) inspect(parse(source, { sourceType: 'module', plugins: ['jsx'] }), (node, ancestors) => {
    if (node.openingElement.name.name !== 'InfoTip') return
    expect(ancestors.filter(name => ['a', 'Link', 'button', 'label'].includes(name)), `${file}:${node.loc.start.line}`).toEqual([])
  })
})
