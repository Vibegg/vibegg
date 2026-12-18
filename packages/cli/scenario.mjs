import fs from 'node:fs'
import fsp from 'node:fs/promises'
import http from 'node:http'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'

export const TRACE_VERSION = 1
export const MAX_STEPS = 200
export const MAX_STEP_WAIT_MS = 10_000
export const MAX_TOTAL_WAIT_MS = 30_000

const DEFAULT_VIEWPORT = Object.freeze({ width: 1280, height: 720 })
const DEFAULT_CLOCK = Object.freeze({
  startMs: 1000,
  bootSettleMs: 200,
  pressSettleMs: 32,
})

const SCENARIO_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/

const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
})

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function assertNonEmptyString(value, label, maxLen = 256) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`Invalid ${label}: expected a non-empty string`)
  }
  if (value.length > maxLen) {
    throw new Error(`Invalid ${label}: exceeds max length (${maxLen})`)
  }
  if (value.includes('\0')) {
    throw new Error(`Invalid ${label}: contains null byte`)
  }
  return value
}

export function validateScenarioName(name) {
  if (typeof name !== 'string' || !SCENARIO_NAME_RE.test(name)) {
    throw new Error(
      `Invalid scenario name "${String(name)}": must match ${SCENARIO_NAME_RE} (no path separators or extensions)`,
    )
  }
  return name
}

export function resolveSafeSubpath(cwd, relativePath, label = 'path') {
  assertNonEmptyString(relativePath, label, 512)
  if (path.isAbsolute(relativePath)) {
    throw new Error(`Invalid ${label} "${relativePath}": must be relative to cwd`)
  }
  const root = path.resolve(cwd)
  const resolved = path.resolve(root, relativePath)
  if (!resolved.startsWith(root + path.sep)) {
    throw new Error(`Invalid ${label} "${relativePath}": escapes game directory`)
  }
  return resolved
}

function validateStep(step, index) {
  const num = index + 1
  if (!isPlainObject(step)) {
    throw new Error(`Invalid step ${num}: must be a JSON object`)
  }
  const keys = Object.keys(step).sort()
  const sig = keys.join(',')

  if (sig === 'keyDown') {
    const keyDown = assertNonEmptyString(step.keyDown, `step ${num}.keyDown`, 64)
    return { keyDown }
  }
  if (sig === 'keyUp') {
    const keyUp = assertNonEmptyString(step.keyUp, `step ${num}.keyUp`, 64)
    return { keyUp }
  }
  if (sig === 'press') {
    const press = assertNonEmptyString(step.press, `step ${num}.press`, 64)
    return { press }
  }
  if (sig === 'waitMs') {
    const ms = step.waitMs
    if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0 || ms > MAX_STEP_WAIT_MS) {
      throw new Error(
        `Invalid step ${num}.waitMs: expected a finite number between 0 and ${MAX_STEP_WAIT_MS}`,
      )
    }
    return { waitMs: ms }
  }
  if (sig === 'visible') {
    const visible = assertNonEmptyString(step.visible, `step ${num}.visible`, 256)
    return { visible }
  }
  if (sig === 'includes,text') {
    const text = assertNonEmptyString(step.text, `step ${num}.text`, 256)
    const includes = assertNonEmptyString(step.includes, `step ${num}.includes`, 512)
    return { text, includes }
  }

  throw new Error(
    `Invalid step ${num}: unsupported step shape {${keys.join(', ')}}. Expected keyDown, keyUp, press, waitMs, visible, or {text, includes}`,
  )
}

export function validateScenario(data) {
  if (!isPlainObject(data)) {
    throw new Error('Invalid scenario JSON: root must be an object')
  }
  const topKeys = Object.keys(data)
  if (topKeys.length !== 1 || topKeys[0] !== 'steps') {
    throw new Error(
      `Invalid scenario JSON: expected only "steps" at top level, got [${topKeys.join(', ')}]`,
    )
  }
  if (!Array.isArray(data.steps)) {
    throw new Error('Invalid scenario JSON: "steps" must be an array')
  }
  if (data.steps.length === 0) {
    throw new Error('Invalid scenario JSON: "steps" must not be empty')
  }
  if (data.steps.length > MAX_STEPS) {
    throw new Error(
      `Invalid scenario JSON: step count ${data.steps.length} exceeds limit of ${MAX_STEPS}`,
    )
  }

  let totalWaitMs = 0
  const steps = data.steps.map((raw, i) => {
    const step = validateStep(raw, i)
    if ('waitMs' in step) {
      totalWaitMs += step.waitMs
    }
    return step
  })

  if (totalWaitMs > MAX_TOTAL_WAIT_MS) {
    throw new Error(
      `Invalid scenario JSON: total waitMs (${totalWaitMs}ms) exceeds limit of ${MAX_TOTAL_WAIT_MS}ms`,
    )
  }

  return { steps, totalWaitMs }
}

export function validateTrace(data) {
  if (!isPlainObject(data)) {
    throw new Error('Invalid trace JSON: root must be an object')
  }
  if (data.version !== TRACE_VERSION) {
    throw new Error(
      `Unsupported trace version "${String(data.version)}": expected version ${TRACE_VERSION}`,
    )
  }
  const scenario = validateScenarioName(data.scenario)
  const { steps, totalWaitMs } = validateScenario({ steps: data.steps })

  if (
    !isPlainObject(data.viewport) ||
    !Number.isInteger(data.viewport.width) ||
    !Number.isInteger(data.viewport.height) ||
    data.viewport.width < 100 ||
    data.viewport.width > 4096 ||
    data.viewport.height < 100 ||
    data.viewport.height > 4096
  ) {
    throw new Error('Invalid trace JSON: invalid viewport dimensions')
  }

  if (
    !isPlainObject(data.clock) ||
    typeof data.clock.startMs !== 'number' ||
    !Number.isFinite(data.clock.startMs) ||
    data.clock.startMs < 0 ||
    typeof data.clock.bootSettleMs !== 'number' ||
    !Number.isFinite(data.clock.bootSettleMs) ||
    data.clock.bootSettleMs < 0 ||
    data.clock.bootSettleMs > 5000 ||
    typeof data.clock.pressSettleMs !== 'number' ||
    !Number.isFinite(data.clock.pressSettleMs) ||
    data.clock.pressSettleMs < 0 ||
    data.clock.pressSettleMs > 1000
  ) {
    throw new Error('Invalid trace JSON: invalid clock configuration')
  }

  if (!Array.isArray(data.timeline)) {
    throw new Error('Invalid trace JSON: "timeline" must be an array')
  }

  return {
    version: TRACE_VERSION,
    scenario,
    viewport: { width: data.viewport.width, height: data.viewport.height },
    clock: {
      startMs: data.clock.startMs,
      bootSettleMs: data.clock.bootSettleMs,
      pressSettleMs: data.clock.pressSettleMs,
    },
    steps,
    totalWaitMs,
    timeline: data.timeline,
  }
}

function summarizeStep(step) {
  if ('keyDown' in step) return `keyDown(${step.keyDown})`
  if ('keyUp' in step) return `keyUp(${step.keyUp})`
  if ('press' in step) return `press(${step.press})`
  if ('waitMs' in step) return `waitMs(${step.waitMs})`
  if ('visible' in step) return `visible(${step.visible})`
  if ('text' in step) return `text(${step.text} includes ${JSON.stringify(step.includes)})`
  return JSON.stringify(step)
}

export function formatFailureReport({
  command,
  scenario,
  stepNumber,
  totalSteps,
  step,
  expected,
  actual,
  recorded,
  recentSteps = [],
  screenshotPath,
  retryCommand,
}) {
  const stepLabel = stepNumber === 0 ? 'boot (step 0)' : `step ${stepNumber}/${totalSteps}`
  const lines = [
    `FAIL ${command} ${scenario} at ${stepLabel}`,
    `action:     ${step ? summarizeStep(step) : 'page load'}`,
    `expected:   ${expected}`,
    `actual:     ${actual}`,
  ]
  if (recorded !== undefined) {
    lines.push(`recorded:   ${recorded}`)
  }
  if (recentSteps.length > 0) {
    lines.push(`recent:     ${recentSteps.join(' -> ')}`)
  }
  if (screenshotPath) {
    lines.push(`screenshot: ${screenshotPath}`)
  }
  lines.push(`retry:      ${retryCommand}`)
  return lines.join('\n')
}

async function readJsonFile(filePath, label) {
  let raw
  try {
    raw = await fsp.readFile(filePath, 'utf8')
  } catch (err) {
    throw new Error(`Failed to read ${label} at ${filePath}: ${err.message}`)
  }
  try {
    return JSON.parse(raw)
  } catch (err) {
    throw new Error(`Invalid JSON in ${label} (${filePath}): ${err.message}`)
  }
}

function loadPlaywrightChromium(cwd) {
  const pkgJsonPath = path.join(cwd, 'package.json')
  if (!fs.existsSync(pkgJsonPath)) {
    throw new Error(`Missing package.json in game directory: ${pkgJsonPath}`)
  }
  try {
    const req = createRequire(pkgJsonPath)
    const pw = req('@playwright/test')
    if (!pw?.chromium) {
      throw new Error('@playwright/test did not export chromium')
    }
    return pw.chromium
  } catch (err) {
    throw new Error(
      `Failed to load @playwright/test from ${pkgJsonPath}: ${err.message}`,
    )
  }
}

function findCachedChromiumExecutable(chromium) {
  try {
    const defaultPath = chromium.executablePath()
    if (defaultPath && fs.existsSync(defaultPath)) {
      return defaultPath
    }
  } catch {
    // Fall through to cache directories.
  }

  const cacheDirs = [
    path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright'),
    path.join(os.homedir(), '.cache', 'ms-playwright'),
  ]
  const candidates = [
    ['chrome-headless-shell-mac-arm64', 'chrome-headless-shell'],
    ['chrome-headless-shell-mac-x64', 'chrome-headless-shell'],
    [
      'chrome-mac-arm64',
      'Google Chrome for Testing.app',
      'Contents',
      'MacOS',
      'Google Chrome for Testing',
    ],
    [
      'chrome-mac-x64',
      'Google Chrome for Testing.app',
      'Contents',
      'MacOS',
      'Google Chrome for Testing',
    ],
    ['chrome-headless-shell-linux64', 'chrome-headless-shell'],
    ['chrome-linux', 'chrome'],
  ]

  for (const cacheDir of cacheDirs) {
    if (!fs.existsSync(cacheDir)) continue
    let entries
    try {
      entries = fs.readdirSync(cacheDir).sort().reverse()
    } catch {
      continue
    }
    for (const dir of entries) {
      for (const rel of candidates) {
        const full = path.join(cacheDir, dir, ...rel)
        if (fs.existsSync(full)) return full
      }
    }
  }
  return undefined
}

async function launchBrowser(chromium) {
  try {
    return await chromium.launch({ channel: 'chrome', headless: true })
  } catch (chromeErr) {
    const executablePath = findCachedChromiumExecutable(chromium)
    if (executablePath) {
      return await chromium.launch({ executablePath, headless: true })
    }
    try {
      return await chromium.launch({ headless: true })
    } catch (fallbackErr) {
      throw new Error(
        `Could not launch Chrome or Chromium headless (chrome: ${chromeErr.message}; fallback: ${fallbackErr.message})`,
      )
    }
  }
}

async function startDistServer(distDir) {
  const distRoot = path.resolve(distDir)
  const indexHtml = path.join(distRoot, 'index.html')
  if (!fs.existsSync(indexHtml)) {
    throw new Error(`Missing built game at ${indexHtml}. Run the game build first.`)
  }

  const realRoot = await fsp.realpath(distRoot)
  const server = http.createServer((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.statusCode = 405
      res.end('Method Not Allowed')
      return
    }

    let rawPathname = '/'
    try {
      rawPathname = decodeURIComponent((req.url || '/').split('?')[0])
    } catch {
      res.statusCode = 400
      res.end('Bad Request')
      return
    }

    if (rawPathname.includes('\0')) {
      res.statusCode = 400
      res.end('Bad Request')
      return
    }

    const relPath = rawPathname === '/' ? 'index.html' : rawPathname.replace(/^\/+/, '')
    const filePath = path.resolve(distRoot, relPath)
    if (filePath !== distRoot && !filePath.startsWith(distRoot + path.sep)) {
      res.statusCode = 403
      res.end('Forbidden')
      return
    }

    if (rawPathname === '/favicon.ico' && !fs.existsSync(filePath)) {
      res.statusCode = 204
      res.end()
      return
    }

    let stat
    try {
      const realFile = fs.realpathSync(filePath)
      if (!realFile.startsWith(realRoot + path.sep)) {
        res.statusCode = 403
        res.end('Forbidden')
        return
      }
      stat = fs.statSync(realFile)
    } catch {
      res.statusCode = 404
      res.end('Not Found')
      return
    }

    if (!stat.isFile()) {
      res.statusCode = 404
      res.end('Not Found')
      return
    }

    const ext = path.extname(filePath).toLowerCase()
    res.statusCode = 200
    res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream')
    res.setHeader('Cache-Control', 'no-store')
    if (req.method === 'HEAD') {
      res.end()
      return
    }
    const stream = fs.createReadStream(filePath)
    stream.on('error', () => {
      if (!res.headersSent) res.statusCode = 500
      res.end()
    })
    stream.pipe(res)
  })

  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      server.removeListener('error', reject)
      resolve()
    })
  })

  const addr = server.address()
  const url = `http://127.0.0.1:${addr.port}/`
  const close = async () => {
    server.closeAllConnections?.()
    await new Promise((resolve) => server.close(() => resolve()))
  }

  return { url, close }
}

async function captureFailureScreenshot(page, screenshotPath) {
  try {
    await fsp.mkdir(path.dirname(screenshotPath), { recursive: true })
    await page.screenshot({ path: screenshotPath, fullPage: true })
    return screenshotPath
  } catch {
    return undefined
  }
}

async function executeSteps({
  cwd,
  command,
  scenario,
  steps,
  viewport,
  clock,
  recordedTimeline,
  screenshotPath,
  retryCommand,
}) {
  const chromium = loadPlaywrightChromium(cwd)
  const server = await startDistServer(path.join(cwd, 'dist'))
  let browser
  let context

  try {
    browser = await launchBrowser(chromium)
    context = await browser.newContext({ viewport })
    const page = await context.newPage()

    const consoleErrors = []
    const pageErrors = []
    let trackingErrors = true

    page.on('pageerror', (err) => {
      if (trackingErrors) pageErrors.push(`pageerror: ${err.message}`)
    })
    page.on('console', (msg) => {
      if (trackingErrors && msg.type() === 'error') {
        consoleErrors.push(`console.error: ${msg.text()}`)
      }
    })

    const failAt = async ({ stepNumber, step, expected, actual, recentSteps }) => {
      trackingErrors = false
      const savedShot = await captureFailureScreenshot(page, screenshotPath)
      const recordedEntry =
        Array.isArray(recordedTimeline) && stepNumber > 0
          ? recordedTimeline[stepNumber - 1]?.observed
          : undefined
      const recorded = recordedEntry !== undefined ? JSON.stringify(recordedEntry) : undefined
      throw new Error(
        formatFailureReport({
          command,
          scenario,
          stepNumber,
          totalSteps: steps.length,
          step,
          expected,
          actual,
          recorded,
          recentSteps,
          screenshotPath: savedShot,
          retryCommand,
        }),
      )
    }

    // Give Playwright time to pause before navigating to the game.
    await page.clock.install({ time: clock.startMs - 1000 })
    await page.clock.pauseAt(clock.startMs)
    await page.goto(server.url, { waitUntil: 'load' })
    let clockMs = clock.startMs
    if (clock.bootSettleMs > 0) {
      await page.clock.runFor(clock.bootSettleMs)
      clockMs += clock.bootSettleMs
    }

    if (pageErrors.length > 0 || consoleErrors.length > 0) {
      await failAt({
        stepNumber: 0,
        step: null,
        expected: 'no console or page errors on load',
        actual: [...pageErrors, ...consoleErrors].join(' | '),
        recentSteps: [],
      })
    }

    const timeline = []
    const recent = []

    for (let i = 0; i < steps.length; i++) {
      const step = steps[i]
      const stepNumber = i + 1
      const stepStartMs = clockMs
      const prevConsoleCount = consoleErrors.length
      const prevPageCount = pageErrors.length
      recent.push(summarizeStep(step))
      if (recent.length > 6) recent.shift()

      let observed

      if ('keyDown' in step) {
        await page.keyboard.down(step.keyDown)
        observed = { keyDown: step.keyDown }
      } else if ('keyUp' in step) {
        await page.keyboard.up(step.keyUp)
        observed = { keyUp: step.keyUp }
      } else if ('press' in step) {
        await page.keyboard.press(step.press)
        if (clock.pressSettleMs > 0) {
          await page.clock.runFor(clock.pressSettleMs)
          clockMs += clock.pressSettleMs
        }
        observed = { press: step.press, settledMs: clock.pressSettleMs }
      } else if ('waitMs' in step) {
        if (step.waitMs > 0) {
          await page.clock.runFor(step.waitMs)
          clockMs += step.waitMs
        }
        observed = { waitedMs: step.waitMs }
      } else if ('visible' in step) {
        const loc = page.locator(step.visible)
        const count = await loc.count()
        const isVisible = count > 0 ? await loc.first().isVisible() : false
        if (!isVisible) {
          await failAt({
            stepNumber,
            step,
            expected: `element "${step.visible}" to be visible`,
            actual: count === 0 ? 'element not found' : 'element exists but is hidden',
            recentSteps: recent,
          })
        }
        observed = { selector: step.visible, visible: true }
      } else if ('text' in step) {
        const loc = page.locator(step.text)
        const count = await loc.count()
        if (count === 0) {
          await failAt({
            stepNumber,
            step,
            expected: `element "${step.text}" text to include ${JSON.stringify(step.includes)}`,
            actual: 'element not found',
            recentSteps: recent,
          })
        }
        const rawText = (await loc.first().textContent({ timeout: 1000 })) ?? ''
        const normalized = rawText.replace(/\s+/g, ' ').trim()
        if (!rawText.includes(step.includes) && !normalized.includes(step.includes)) {
          await failAt({
            stepNumber,
            step,
            expected: `element "${step.text}" text to include ${JSON.stringify(step.includes)}`,
            actual: JSON.stringify(normalized),
            recentSteps: recent,
          })
        }
        observed = { selector: step.text, text: normalized }
      }

      const newErrors = [
        ...pageErrors.slice(prevPageCount),
        ...consoleErrors.slice(prevConsoleCount),
      ]
      if (newErrors.length > 0) {
        await failAt({
          stepNumber,
          step,
          expected: 'no console or page errors',
          actual: newErrors.join(' | '),
          recentSteps: recent,
        })
      }

      timeline.push({
        step: stepNumber,
        action: step,
        atMs: stepStartMs,
        endMs: clockMs,
        durationMs: clockMs - stepStartMs,
        observed,
      })
    }

    trackingErrors = false
    return {
      timeline,
      totalClockMs: clockMs - clock.startMs,
      consoleErrors,
      pageErrors,
    }
  } finally {
    await context?.close().catch(() => {})
    await browser?.close().catch(() => {})
    await server.close().catch(() => {})
  }
}

export async function runScenario({ cwd, command, argument } = {}) {
  if (typeof cwd !== 'string' || !path.isAbsolute(cwd)) {
    throw new Error(`Invalid cwd "${String(cwd)}": expected an absolute path`)
  }
  if (!fs.existsSync(cwd) || !fs.statSync(cwd).isDirectory()) {
    throw new Error(`Game directory does not exist: ${cwd}`)
  }
  if (command !== 'scenario' && command !== 'replay') {
    throw new Error(`Unsupported command "${String(command)}": expected "scenario" or "replay"`)
  }
  assertNonEmptyString(argument, 'argument', 512)

  const vibeggDir = path.join(cwd, '.vibegg')

  if (command === 'scenario') {
    const name = validateScenarioName(argument)
    const scenarioPath = resolveSafeSubpath(cwd, path.join('scenarios', `${name}.json`), 'scenario')
    const raw = await readJsonFile(scenarioPath, 'scenario')
    const { steps } = validateScenario(raw)

    const tracePath = path.join(vibeggDir, `${name}.json`)
    const screenshotPath = path.join(vibeggDir, `${name}-failure.png`)
    const retryCommand = `vibegg scenario ${name}`

    const run = await executeSteps({
      cwd,
      command: 'scenario',
      scenario: name,
      steps,
      viewport: DEFAULT_VIEWPORT,
      clock: DEFAULT_CLOCK,
      recordedTimeline: null,
      screenshotPath,
      retryCommand,
    })

    const trace = {
      version: TRACE_VERSION,
      scenario: name,
      recordedAt: new Date().toISOString(),
      viewport: DEFAULT_VIEWPORT,
      clock: DEFAULT_CLOCK,
      steps,
      timeline: run.timeline,
      summary: {
        passed: true,
        stepCount: steps.length,
        totalClockMs: run.totalClockMs,
        consoleErrors: run.consoleErrors,
        pageErrors: run.pageErrors,
      },
    }

    await fsp.mkdir(vibeggDir, { recursive: true })
    await fsp.writeFile(tracePath, JSON.stringify(trace, null, 2) + '\n', 'utf8')

    process.stdout.write(
      `PASS scenario ${name} (${steps.length} steps, ${run.totalClockMs}ms clock) -> ${path.relative(cwd, tracePath)}\n`,
    )

    return {
      ok: true,
      command: 'scenario',
      scenario: name,
      tracePath,
      stepsExecuted: steps.length,
      totalClockMs: run.totalClockMs,
      timeline: run.timeline,
    }
  }

  // command === 'replay'
  const tracePath = resolveSafeSubpath(cwd, argument, 'trace path')
  if (path.extname(tracePath).toLowerCase() !== '.json') {
    throw new Error(`Invalid trace path "${argument}": expected a .json file`)
  }
  const rawTrace = await readJsonFile(tracePath, 'trace')
  const trace = validateTrace(rawTrace)

  const screenshotPath = path.join(vibeggDir, `${trace.scenario}-replay-failure.png`)
  const retryCommand = `vibegg replay ${argument}`

  const run = await executeSteps({
    cwd,
    command: 'replay',
    scenario: trace.scenario,
    steps: trace.steps,
    viewport: trace.viewport,
    clock: trace.clock,
    recordedTimeline: trace.timeline,
    screenshotPath,
    retryCommand,
  })

  process.stdout.write(
    `PASS replay ${trace.scenario} (${trace.steps.length} steps, ${run.totalClockMs}ms clock) <- ${argument}\n`,
  )

  return {
    ok: true,
    command: 'replay',
    scenario: trace.scenario,
    tracePath,
    stepsExecuted: trace.steps.length,
    totalClockMs: run.totalClockMs,
    timeline: run.timeline,
  }
}
