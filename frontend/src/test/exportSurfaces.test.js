import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { exportSurfaces } from './exportSurfaces'

it('registers every production ExportMenu file and requires parity coverage when ready', () => {
  const root = resolve('src')
  const scan = dir => readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? scan(`${dir}/${entry.name}`) : [`${dir}/${entry.name}`])
  const files = scan(root).filter(file => /\.[jt]sx?$/.test(file) && !file.includes('/test/') && /<ExportMenu\b|ExportMenu spec/.test(readFileSync(file, 'utf8'))).map(file => file.slice(root.length + 1))
  expect(exportSurfaces.map(surface => surface.file).sort()).toEqual(files.sort())
  for (const surface of exportSurfaces.filter(surface => !surface.pending)) {
    for (const test of new Set([surface.test, ...Object.values(surface.specs ?? {})])) {
      expect(existsSync(resolve(root, test))).toBe(true)
      expect(readFileSync(resolve(root, test), 'utf8')).toContain('expectExportParity(')
    }
  }
  console.info(`Export parity pending: ${exportSurfaces.filter(surface => surface.pending).length}`)
})
