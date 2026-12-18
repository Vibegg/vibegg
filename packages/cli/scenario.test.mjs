import assert from 'node:assert/strict'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  formatFailureReport,
  MAX_STEP_WAIT_MS,
  MAX_STEPS,
  resolveSafeSubpath,
  runScenario,
  TRACE_VERSION,
  validateScenario,
  validateScenarioName,
  validateTrace,
} from './scenario.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(__dirname, '../..')
const TRAIN_SEVEN_DIR = path.join(REPO_ROOT, 'train-seven')

async function createTempTrainSevenCopy() {
  const tempDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'vibegg-train-seven-'))
  await fsp.copyFile(path.join(TRAIN_SEVEN_DIR, 'package.json'), path.join(tempDir, 'package.json'))
  await fsp.cp(path.join(TRAIN_SEVEN_DIR, 'dist'), path.join(tempDir, 'dist'), {
    recursive: true,
  })
  await fsp.cp(path.join(TRAIN_SEVEN_DIR, 'scenarios'), path.join(tempDir, 'scenarios'), {
    recursive: true,
  })
  await fsp.symlink(
    path.join(TRAIN_SEVEN_DIR, 'node_modules'),
    path.join(tempDir, 'node_modules'),
    'dir',
  )
  return tempDir
}

describe('scenario validation and formatting', () => {
  it('validates scenario names safely', () => {
    assert.equal(validateScenarioName('pause-release'), 'pause-release')
    assert.equal(validateScenarioName('jump_01'), 'jump_01')

    for (const bad of ['', '../evil', 'a/b', 'a\\b', '.hidden', 'pause.json', 'a b', '-bad']) {
      assert.throws(() => validateScenarioName(bad), /Invalid scenario name/)
    }
  })

  it('prevents path traversal when resolving trace subpaths', () => {
    const base = '/tmp/fake-game'
    assert.equal(
      resolveSafeSubpath(base, '.vibegg/pause-release.json', 'trace'),
      path.resolve(base, '.vibegg/pause-release.json'),
    )
    assert.throws(() => resolveSafeSubpath(base, '../escape.json', 'trace'), /escapes/)
    assert.throws(() => resolveSafeSubpath(base, '/etc/passwd', 'trace'), /must be relative/)
    assert.throws(() => resolveSafeSubpath(base, 'bad\0path.json', 'trace'), /null byte/)
  })

  it('validates scenario contract, step types, count, and timing limits', () => {
    const valid = validateScenario({
      steps: [
        { press: 'Enter' },
        { visible: '[data-action=pause]' },
        { keyDown: 'Space' },
        { waitMs: 160 },
        { keyUp: 'Space' },
        { text: '#status', includes: 'Airborne' },
      ],
    })
    assert.equal(valid.steps.length, 6)
    assert.equal(valid.totalWaitMs, 160)

    assert.throws(() => validateScenario(null), /root must be an object/)
    assert.throws(() => validateScenario({ steps: [], extra: 1 }), /only "steps"/)
    assert.throws(() => validateScenario({ steps: [] }), /must not be empty/)
    assert.throws(
      () =>
        validateScenario({
          steps: Array.from({ length: MAX_STEPS + 1 }, () => ({ press: 'Enter' })),
        }),
      /exceeds limit/,
    )
    assert.throws(
      () => validateScenario({ steps: [{ waitMs: -1 }] }),
      /between 0 and/,
    )
    assert.throws(
      () => validateScenario({ steps: [{ waitMs: MAX_STEP_WAIT_MS + 1 }] }),
      /between 0 and/,
    )
    assert.throws(
      () =>
        validateScenario({
          steps: [{ waitMs: 10_000 }, { waitMs: 10_000 }, { waitMs: 10_000 }, { waitMs: 1 }],
        }),
      /total waitMs/,
    )
    assert.throws(
      () => validateScenario({ steps: [{ keyDown: 'Space', waitMs: 50 }] }),
      /unsupported step shape/,
    )
    assert.throws(
      () => validateScenario({ steps: [{ click: '#btn' }] }),
      /unsupported step shape/,
    )
    assert.throws(
      () => validateScenario({ steps: [{ text: '#status', includes: '' }] }),
      /non-empty string/,
    )
  })

  it('validates versioned trace schema', () => {
    const goodTrace = {
      version: TRACE_VERSION,
      scenario: 'pause-release',
      viewport: { width: 1280, height: 720 },
      clock: { startMs: 1000, bootSettleMs: 200, pressSettleMs: 32 },
      steps: [{ press: 'Enter' }],
      timeline: [{ step: 1, action: { press: 'Enter' }, atMs: 1000, endMs: 1032, durationMs: 32 }],
    }
    const parsed = validateTrace(goodTrace)
    assert.equal(parsed.version, TRACE_VERSION)
    assert.equal(parsed.scenario, 'pause-release')

    assert.throws(() => validateTrace({ ...goodTrace, version: 99 }), /Unsupported trace version/)
    assert.throws(() => validateTrace({ ...goodTrace, scenario: '../bad' }), /Invalid scenario name/)
    assert.throws(() => validateTrace({ ...goodTrace, viewport: { width: 10, height: 10 } }), /viewport/)
    assert.throws(() => validateTrace({ ...goodTrace, clock: { startMs: -1, bootSettleMs: 0, pressSettleMs: 0 } }), /clock/)
    assert.throws(() => validateTrace({ ...goodTrace, timeline: 'nope' }), /timeline/)
  })

  it('formats actionable failure report with step, expected, actual, screenshot, and retry', () => {
    const report = formatFailureReport({
      command: 'replay',
      scenario: 'pause-release',
      stepNumber: 11,
      totalSteps: 31,
      step: { text: '#ts-card-title', includes: 'Paused' },
      expected: 'element "#ts-card-title" text to include "Paused"',
      actual: '"Run Failed"',
      recorded: '{"selector":"#ts-card-title","text":"Paused"}',
      recentSteps: ['press(Escape)', 'text(#ts-card-title includes "Paused")'],
      screenshotPath: '/tmp/game/.vibegg/pause-release-replay-failure.png',
      retryCommand: 'vibegg replay .vibegg/pause-release.json',
    })
    assert.match(report, /FAIL replay pause-release at step 11\/31/)
    assert.match(report, /expected:\s+element "#ts-card-title" text to include "Paused"/)
    assert.match(report, /actual:\s+"Run Failed"/)
    assert.match(report, /recorded:\s+\{"selector":"#ts-card-title","text":"Paused"\}/)
    assert.match(report, /screenshot:\s+\/tmp\/game\/\.vibegg\/pause-release-replay-failure\.png/)
    assert.match(report, /retry:\s+vibegg replay \.vibegg\/pause-release\.json/)
  })

  it('rejects invalid runScenario arguments before launching browser', async () => {
    await assert.rejects(
      () => runScenario({ cwd: 'relative/path', command: 'scenario', argument: 'pause-release' }),
      /absolute path/,
    )
    await assert.rejects(
      () => runScenario({ cwd: TRAIN_SEVEN_DIR, command: 'unknown', argument: 'pause-release' }),
      /Unsupported command/,
    )
    await assert.rejects(
      () => runScenario({ cwd: TRAIN_SEVEN_DIR, command: 'scenario', argument: '../oops' }),
      /Invalid scenario name/,
    )
    await assert.rejects(
      () => runScenario({ cwd: TRAIN_SEVEN_DIR, command: 'replay', argument: '../oops.json' }),
      /escapes/,
    )
  })
})

describe('train-seven real scenario and replay in isolated temp copy', () => {
  it('keeps linked files outside the built game private', async () => {
    const tempDir = await createTempTrainSevenCopy()
    try {
      await fsp.symlink('../package.json', path.join(tempDir, 'dist', 'linked.json'))
      await fsp.writeFile(path.join(tempDir, 'dist', 'index.html'), `
        <link rel="icon" href="data:,">
        <script type="module">
          const response = await fetch('/linked.json')
          document.body.textContent = response.status
        </script>
        <body></body>`)
      await fsp.writeFile(path.join(tempDir, 'scenarios', 'link.json'),
        JSON.stringify({ steps: [{ text: 'body', includes: '403' }] }))
      await assert.rejects(
        runScenario({ cwd: tempDir, command: 'scenario', argument: 'link' }),
        /console.error:.*403/,
      )
    } finally {
      await fsp.rm(tempDir, { recursive: true, force: true })
    }
  })

  it('runs pause-release scenario, writes self-contained trace, replays without original file or overwriting trace', async () => {
    const tempDir = await createTempTrainSevenCopy()
    try {
      const scenarioRes = await runScenario({
        cwd: tempDir,
        command: 'scenario',
        argument: 'pause-release',
      })
      assert.equal(scenarioRes.ok, true)
      assert.equal(scenarioRes.command, 'scenario')
      assert.equal(scenarioRes.scenario, 'pause-release')
      assert.equal(scenarioRes.stepsExecuted, 31)

      const tracePath = path.join(tempDir, '.vibegg', 'pause-release.json')
      assert.equal(scenarioRes.tracePath, tracePath)
      const traceRawBefore = await fsp.readFile(tracePath, 'utf8')
      const trace = JSON.parse(traceRawBefore)
      assert.equal(trace.version, TRACE_VERSION)
      assert.equal(trace.scenario, 'pause-release')
      assert.equal(trace.steps.length, 31)
      assert.equal(trace.timeline.length, 31)
      assert.equal(trace.summary.passed, true)
      assert.deepEqual(trace.summary.consoleErrors, [])
      assert.deepEqual(trace.summary.pageErrors, [])

      // Confirm trace is independent of scenarios/pause-release.json
      await fsp.unlink(path.join(tempDir, 'scenarios', 'pause-release.json'))
      const mtimeBefore = (await fsp.stat(tracePath)).mtimeMs

      const replayRes = await runScenario({
        cwd: tempDir,
        command: 'replay',
        argument: '.vibegg/pause-release.json',
      })
      assert.equal(replayRes.ok, true)
      assert.equal(replayRes.command, 'replay')
      assert.equal(replayRes.stepsExecuted, 31)

      // Successful replay must never overwrite the trace file
      const traceRawAfter = await fsp.readFile(tracePath, 'utf8')
      const mtimeAfter = (await fsp.stat(tracePath)).mtimeMs
      assert.equal(traceRawAfter, traceRawBefore)
      assert.equal(mtimeAfter, mtimeBefore)
    } finally {
      await fsp.rm(tempDir, { recursive: true, force: true })
    }
  })

  it('fails with step details, screenshot, and retry command on intentional mismatch and preserves trace on replay failure', async () => {
    const tempDir = await createTempTrainSevenCopy()
    try {
      // 1. Intentional assertion failure during scenario
      await fsp.writeFile(
        path.join(tempDir, 'scenarios', 'intentional-fail.json'),
        JSON.stringify(
          {
            steps: [
              { press: 'Enter' },
              { visible: '[data-action=pause]' },
              { press: 'Escape' },
              { text: '#ts-card-title', includes: 'WrongTitle' },
            ],
          },
          null,
          2,
        ),
        'utf8',
      )

      await assert.rejects(
        () => runScenario({ cwd: tempDir, command: 'scenario', argument: 'intentional-fail' }),
        (err) => {
          assert.match(err.message, /FAIL scenario intentional-fail at step 4\/4/)
          assert.match(err.message, /expected:.*WrongTitle/)
          assert.match(err.message, /actual:.*"Paused"/)
          assert.match(err.message, /retry:\s+vibegg scenario intentional-fail/)
          assert.match(err.message, /screenshot:.*intentional-fail-failure\.png/)
          return true
        },
      )

      const scenarioFailShot = path.join(tempDir, '.vibegg', 'intentional-fail-failure.png')
      assert.equal(fs.existsSync(scenarioFailShot), true)
      assert.ok((await fsp.stat(scenarioFailShot)).size > 0)
      assert.equal(fs.existsSync(path.join(tempDir, '.vibegg', 'intentional-fail.json')), false)

      // 2. Record a valid trace, then break the temp build so replay catches a regression without altering the trace
      await runScenario({ cwd: tempDir, command: 'scenario', argument: 'pause-release' })
      const tracePath = path.join(tempDir, '.vibegg', 'pause-release.json')
      const traceRawBefore = await fsp.readFile(tracePath, 'utf8')

      // Inject an intentional regression in temp dist/index.html that swallows Escape keydown
      const distIndex = path.join(tempDir, 'dist', 'index.html')
      const originalHtml = await fsp.readFile(distIndex, 'utf8')
      const brokenHtml = originalHtml.replace(
        '</head>',
        `<script>window.addEventListener('keydown', (e) => { if (e.code === 'Escape') e.stopImmediatePropagation() }, true)</script></head>`,
      )
      await fsp.writeFile(distIndex, brokenHtml, 'utf8')

      await assert.rejects(
        () =>
          runScenario({
            cwd: tempDir,
            command: 'replay',
            argument: '.vibegg/pause-release.json',
          }),
        (err) => {
          assert.match(err.message, /FAIL replay pause-release at step 10\/31/)
          assert.match(err.message, /expected:.*\[data-action=resume\]/)
          assert.match(err.message, /actual:.*hidden/)
          assert.match(err.message, /recorded:.*"visible":true/)
          assert.match(err.message, /retry:\s+vibegg replay \.vibegg\/pause-release\.json/)
          assert.match(err.message, /screenshot:.*pause-release-replay-failure\.png/)
          return true
        },
      )

      const replayFailShot = path.join(tempDir, '.vibegg', 'pause-release-replay-failure.png')
      assert.equal(fs.existsSync(replayFailShot), true)
      assert.ok((await fsp.stat(replayFailShot)).size > 0)
      assert.equal(await fsp.readFile(tracePath, 'utf8'), traceRawBefore)

      // 3. Detect console.error during replay
      const consoleErrorHtml = originalHtml.replace(
        '</head>',
        `<script>console.error('intentional-runtime-error')</script></head>`,
      )
      await fsp.writeFile(distIndex, consoleErrorHtml, 'utf8')

      await assert.rejects(
        () =>
          runScenario({
            cwd: tempDir,
            command: 'replay',
            argument: '.vibegg/pause-release.json',
          }),
        (err) => {
          assert.match(err.message, /boot \(step 0\)/)
          assert.match(err.message, /intentional-runtime-error/)
          return true
        },
      )
    } finally {
      await fsp.rm(tempDir, { recursive: true, force: true })
    }
  })
})
