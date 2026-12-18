import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'

mkdirSync('dist', { recursive: true })
for (const [game, output] of [
  ['templates/platformer', 'lumen-hop.html'],
  ['train-seven', 'train-seven.html'],
]) {
  const run = (command, args) => execFileSync(command, args, { stdio: 'inherit' })
  run('npm', ['ci', '--prefix', game])
  run(process.execPath, ['packages/cli/bin.mjs', 'check', '--cwd', game])
  run(process.execPath, [
    'train-seven/scripts/standalone.mjs', game + '/dist',
    'dist/' + output, game + '/node_modules/phaser/LICENSE.md',
  ])
}
cpSync('site', 'dist', { recursive: true })

// Pages caches for 10 minutes; a content hash stops new HTML loading stale CSS or JS.
let html = readFileSync('dist/index.html', 'utf8')
for (const file of ['style.css', 'copy.js']) {
  const hash = createHash('sha256').update(readFileSync('dist/' + file)).digest('hex').slice(0, 10)
  const next = html.replaceAll(`"${file}"`, `"${file}?v=${hash}"`)
  if (next === html) throw new Error(`index.html does not reference ${file}`)
  html = next
}
writeFileSync('dist/index.html', html)
