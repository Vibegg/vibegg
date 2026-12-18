import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'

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

// Use the starter's locked Vite installation. A classic script also runs from file://.
const fromStarter = createRequire(new URL('../templates/platformer/package.json', import.meta.url))
const { build } = fromStarter('vite')
await build({
  configFile: false,
  resolve: { alias: { '@vibegg/platformer': fromStarter.resolve('@vibegg/platformer') } },
  build: {
    emptyOutDir: false,
    lib: { name: 'VibeggJump', entry: 'scripts/jump.mjs', formats: ['iife'], fileName: () => 'jump.js' },
  },
})
