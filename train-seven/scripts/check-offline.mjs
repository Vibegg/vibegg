import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { chromium } from '@playwright/test'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT_DIR = path.resolve(__dirname, '..')
const HTML_PATH = path.join(ROOT_DIR, 'Train-Seven-Courier.html')
const ARTIFACTS_DIR = path.join(ROOT_DIR, 'artifacts')

function findCachedHeadlessShell() {
  const defaultPath = chromium.executablePath()
  if (fs.existsSync(defaultPath)) return defaultPath

  const cacheDir = path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright')
  if (!fs.existsSync(cacheDir)) return undefined

  for (const dir of fs.readdirSync(cacheDir).sort().reverse()) {
    const shell = path.join(
      cacheDir,
      dir,
      'chrome-headless-shell-mac-arm64',
      'chrome-headless-shell',
    )
    if (fs.existsSync(shell)) return shell
  }
  return undefined
}

async function launchBrowser() {
  try {
    return await chromium.launch({ channel: 'chrome', headless: true })
  } catch {
    const executablePath = findCachedHeadlessShell()
    if (!executablePath) {
      throw new Error('Neither channel "chrome" nor cached mac headless shell was found')
    }
    return await chromium.launch({ executablePath, headless: true })
  }
}

async function pollUntil(check, { timeoutMs = 10_000, intervalMs = 40, label = 'condition' } = {}) {
  const deadline = Date.now() + timeoutMs
  let lastError
  while (Date.now() < deadline) {
    try {
      const value = await check()
      if (value) return value
    } catch (err) {
      if (err?.fatal) throw err
      lastError = err
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs))
  }
  throw new Error(
    `Timed out after ${timeoutMs}ms waiting for ${label}${lastError ? `: ${lastError.message}` : ''}`,
  )
}

async function readTimerSec(page) {
  const txt = (await page.locator('.ts-timer').textContent()) ?? ''
  const parsed = Number.parseFloat(txt.replace('s', '').trim())
  return Number.isFinite(parsed) ? parsed : Number.POSITIVE_INFINITY
}

async function touchLowerHalf(page, cdp, holdMs) {
  const box = await page.locator('#game canvas').boundingBox()
  assert.ok(box, 'Canvas bounding box must exist')
  const x = Math.round(box.x + box.width * 0.5)
  const y = Math.round(box.y + box.height * 0.78)
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x, y, id: 1 }],
  })
  await page.waitForTimeout(holdMs)
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchEnd',
    touchPoints: [],
  })
}

async function main() {
  assert.ok(fs.existsSync(HTML_PATH), `Missing packaged file: ${HTML_PATH}`)
  fs.mkdirSync(ARTIFACTS_DIR, { recursive: true })

  let browser
  let context
  let cdp

  const errors = []
  const externalRequests = []

  try {
    browser = await launchBrowser()
    context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    })

    await context.route(/^https?:/i, async (route) => {
      externalRequests.push(route.request().url())
      await route.abort()
    })

    const page = await context.newPage()
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`))
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        errors.push(`console.error: ${msg.text()}`)
      }
    })
    page.on('request', (req) => {
      const url = req.url()
      if (!url.startsWith('file:') && !url.startsWith('data:') && !url.startsWith('blob:')) {
        externalRequests.push(url)
      }
    })

    cdp = await context.newCDPSession(page)

    await page.goto(pathToFileURL(HTML_PATH).href, { waitUntil: 'domcontentloaded' })
    await page.locator('#game canvas').waitFor({ state: 'visible', timeout: 10_000 })

    const startBtn = page.locator('[data-action="start"]')
    await startBtn.waitFor({ state: 'visible', timeout: 10_000 })
    await startBtn.tap()

    const pauseBtn = page.locator('[data-action="pause"]')
    const parcelPill = page.locator('.ts-parcel-pill')
    const timer = page.locator('.ts-timer')
    const cardTitle = page.locator('#ts-card-title')

    await pauseBtn.waitFor({ state: 'visible', timeout: 5_000 })

    // 1. Jump Gap 1 (~1.04s elapsed -> timer <= 24.1s)
    await pollUntil(async () => (await readTimerSec(page)) <= 24.1, {
      timeoutMs: 3_000,
      label: 'Gap 1 window (timer <= 24.1s)',
    })
    await touchLowerHalf(page, cdp, 260)

    // 2. Grab primary parcel at x=2020 (~7.31s elapsed -> jump around 6.9s, timer <= 18.1s)
    await pollUntil(async () => (await readTimerSec(page)) <= 18.1, {
      timeoutMs: 8_000,
      label: 'Primary parcel window (timer <= 18.1s)',
    })
    await touchLowerHalf(page, cdp, 320)
    await pollUntil(
      async () => ((await parcelPill.textContent()) ?? '').includes('Parcel: Carried'),
      { timeoutMs: 3_000, label: 'Parcel: Carried' },
    )
    await page.screenshot({ path: path.join(ARTIFACTS_DIR, 'offline-playing.png'), fullPage: true })

    // 3. Jump Gap 2 (~8.58s elapsed -> timer <= 16.6s)
    await pollUntil(async () => (await readTimerSec(page)) <= 16.6, {
      timeoutMs: 4_000,
      label: 'Gap 2 window (timer <= 16.6s)',
    })
    await touchLowerHalf(page, cdp, 320)

    // 4. Steam Boost cue (~17.28s elapsed) -> jump inside [0, 240) ms window
    const steamPip = page.locator('.ts-steam-pip')
    await pollUntil(
      async () => {
        if (await cardTitle.isVisible()) {
          const title = await cardTitle.textContent()
          const sub = await page.locator('.ts-card-subtitle').textContent().catch(() => '')
          const err = new Error(`Run ended early (${title}: ${sub}) at timer=${await timer.textContent()}`)
          err.fatal = true
          throw err
        }
        return await steamPip.isVisible()
      },
      { timeoutMs: 12_000, intervalMs: 25, label: 'Steam Boost cue' },
    )
    await page.waitForTimeout(50)
    await touchLowerHalf(page, cdp, 360)

    // 5. Smoke test tap pause/resume on Roof 4
    await page.waitForTimeout(1_000)
    await pauseBtn.tap()
    await pollUntil(async () => (await cardTitle.textContent()) === 'Paused', {
      timeoutMs: 3_000,
      label: 'Paused card',
    })
    const frozenTime = await timer.textContent()
    await page.waitForTimeout(250)
    assert.equal(await timer.textContent(), frozenTime, 'Timer should freeze while paused')

    const resumeBtn = page.locator('[data-action="resume"]')
    await resumeBtn.tap()
    await pauseBtn.waitFor({ state: 'visible', timeout: 3_000 })

    // 6. Reach station before 25s deadline -> assert actual visible Delivered
    await pollUntil(
      async () => (await cardTitle.isVisible()) && (await cardTitle.textContent()) === 'Delivered',
      { timeoutMs: 12_000, label: 'Delivered card' },
    )
    await page.screenshot({ path: path.join(ARTIFACTS_DIR, 'offline-won.png'), fullPage: true })

    assert.deepEqual(externalRequests, [], `Unexpected external requests: ${externalRequests.join(', ')}`)
    assert.deepEqual(errors, [], `Unexpected browser errors: ${errors.join(' | ')}`)

    console.log('PASS: Train-Seven-Courier.html offline mobile touch win verified (Delivered, 0 errors, 0 external requests).')
  } finally {
    await cdp?.detach().catch(() => {})
    await context?.close().catch(() => {})
    await browser?.close().catch(() => {})
  }
}

main().catch((err) => {
  console.error('FAIL:', err)
  process.exitCode = 1
})
