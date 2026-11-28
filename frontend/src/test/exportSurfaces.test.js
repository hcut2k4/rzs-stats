import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { exportSurfaces, coverageErrors } from './exportSurfaces'

it('registers every production menu and requires a literal parity surface id for each', () => {
  const root = resolve('src')
  const scan = dir => readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? scan(`${dir}/${entry.name}`) : [`${dir}/${entry.name}`])
  const sources = Object.fromEntries(scan(root).filter(file => /\.[jt]sx?$/.test(file)).map(file => [file.slice(root.length + 1), readFileSync(file, 'utf8')]))
  const files = Object.keys(sources).filter(file => !file.startsWith('test/') && /<ExportMenu\b/.test(sources[file]))
  expect(exportSurfaces.map(surface => surface.file).sort()).toEqual(files.sort())
  expect(coverageErrors(exportSurfaces, sources)).toEqual([])
})

const registry = [{ file: 'page.jsx', specs: { first: 'parity.test.jsx' } }]
it('rejects an uncovered second menu in a registered file', () => {
  expect(coverageErrors(registry, { 'page.jsx': '<ExportMenu /><ExportMenu />', 'parity.test.jsx': "expectExportParity({ surface: 'first' })" })).toEqual(['page.jsx: 2 menus, 1 surface ids'])
})

it('rejects a test that asserts another surface instead of this menu', () => {
  expect(coverageErrors(registry, { 'page.jsx': '<ExportMenu />', 'parity.test.jsx': "expectExportParity({ surface: 'second' })" })).toEqual(['first: missing surface assertion in parity.test.jsx'])
})
