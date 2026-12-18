import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const distDir = process.argv[2] ? path.resolve(process.argv[2]) : path.join(rootDir, 'dist')
const outFile = process.argv[3]
  ? path.resolve(process.argv[3])
  : path.join(rootDir, 'Train-Seven-Courier.html')
const licenseFile = process.argv[4]
  ? path.resolve(process.argv[4])
  : path.join(rootDir, 'node_modules/phaser/LICENSE.md')

const indexPath = path.join(distDir, 'index.html')
if (!fs.existsSync(indexPath)) {
  throw new Error(`Missing build entry: ${indexPath}`)
}
if (!fs.existsSync(licenseFile)) {
  throw new Error(`Missing Phaser license: ${licenseFile}`)
}

function readAsset(ref) {
  const cleanRef = ref.split(/[?#]/)[0].replace(/^\/+/, '')
  const assetPath = path.resolve(distDir, cleanRef)
  if (!fs.existsSync(assetPath)) {
    throw new Error(`Missing referenced asset: ${assetPath}`)
  }
  return fs.readFileSync(assetPath, 'utf8')
}

let html = fs.readFileSync(indexPath, 'utf8')

html = html.replace(/<link\b([^>]*?)>/gi, (tag, attrs) => {
  const rel = attrs.match(/\brel=["']([^"']+)["']/i)?.[1]?.toLowerCase()
  const href = attrs.match(/\bhref=["']([^"']+)["']/i)?.[1]
  if (rel === 'stylesheet' && href) {
    const css = readAsset(href).replace(/<\/(style)/gi, '<\\/$1')
    return `<style>\n${css}\n</style>`
  }
  if (rel === 'modulepreload') return ''
  return tag
})

html = html.replace(/<script\b([^>]*?)>\s*<\/script>/gi, (tag, attrs) => {
  const src = attrs.match(/\bsrc=["']([^"']+)["']/i)?.[1]
  if (!src) return tag
  const js = readAsset(src)
    .replace(/<!--/g, '<\\!--')
    .replace(/<\/(script)/gi, '<\\/$1')
  const isModule = /\btype=["']module["']/i.test(attrs)
  return `<script${isModule ? ' type="module"' : ''}>\n${js}\n</script>`
})

const license = [
  path.join(rootDir, '../LICENSE'),
  licenseFile,
  path.resolve(licenseFile, '../../eventemitter3/LICENSE'),
]
  .map(file => fs.readFileSync(file, 'utf8').trim())
  .join('\n\n')
  .replace(/-->/g, '--\\>')
const attribution = `<!--\nVibegg, Phaser and EventEmitter3 licenses:\n${license}\n-->\n`
html = /<\/html>/i.test(html)
  ? html.replace(/<\/html>/i, () => `${attribution}</html>`)
  : `${html}\n${attribution}`

fs.mkdirSync(path.dirname(outFile), { recursive: true })
fs.writeFileSync(outFile, html, 'utf8')
console.log(`Generated ${outFile} (${Buffer.byteLength(html, 'utf8')} bytes)`)
