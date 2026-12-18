import fs from 'node:fs'
import path from 'node:path'
import { expect, test, type Page } from '@playwright/test'

const ARTIFACTS_DIR = path.resolve('artifacts')
fs.mkdirSync(ARTIFACTS_DIR, { recursive: true })

function attachErrorCollector(page: Page): string[] {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`))
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      errors.push(`console.error: ${msg.text()}`)
    }
  })
  return errors
}

async function touchLowerHalf(
  page: Page,
  cdp: Awaited<ReturnType<ReturnType<Page['context']>['newCDPSession']>>,
  holdMs: number,
): Promise<void> {
  const box = await page.locator('#game canvas').boundingBox()
  expect(box).not.toBeNull()
  const x = Math.round(box!.x + box!.width * 0.5)
  const y = Math.round(box!.y + box!.height * 0.78)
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

async function waitUntilTimerAtMost(page: Page, maxSec: number, timeout = 15_000): Promise<void> {
  await page.waitForFunction(
    (target) => {
      const el = document.querySelector('.ts-timer')
      if (!el || !el.textContent) return false
      const sec = Number.parseFloat(el.textContent.replace('s', ''))
      return Number.isFinite(sec) && sec <= target
    },
    maxSec,
    { polling: 'raf', timeout },
  )
}

test.describe('Train Seven Courier built release paths', () => {
  test('mobile touch path: menu, pause/focus, missed backup loss, retry lock, and fall loss', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    })
    const page = await context.newPage()
    const cdp = await context.newCDPSession(page)
    const errors = attachErrorCollector(page)

    await page.goto('/')
    await expect(page.locator('#game canvas')).toBeVisible()
    const startBtn = page.locator('[data-action="start"]')
    await expect(startBtn).toBeVisible()

    await page.screenshot({ path: path.join(ARTIFACTS_DIR, 'mobile-menu.png'), fullPage: true })

    await startBtn.tap()
    const timer = page.locator('.ts-timer')
    const parcelPill = page.locator('.ts-parcel-pill')
    const pauseBtn = page.locator('[data-action="pause"]')
    await expect(pauseBtn).toBeVisible()
    await expect(parcelPill).toContainText('Parcel: Waiting')

    // Clear Gap 1 (~1.04s elapsed -> timer <= 24.1s) via lower-half touch hold
    await waitUntilTimerAtMost(page, 24.1, 4_000)
    await touchLowerHalf(page, cdp, 260)
    await page.screenshot({ path: path.join(ARTIFACTS_DIR, 'mobile-playing.png'), fullPage: true })

    // Pause via HUD button, verify timer freezes and focus can reach Resume
    await pauseBtn.tap()
    const cardTitle = page.locator('#ts-card-title')
    await expect(cardTitle).toHaveText('Paused')
    const frozenTime = await timer.textContent()
    await page.waitForTimeout(300)
    expect(await timer.textContent()).toBe(frozenTime)

    const resumeBtn = page.locator('[data-action="resume"]')
    await resumeBtn.focus()
    await expect(resumeBtn).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(pauseBtn).toBeVisible()

    // Skip primary at 6s, clear Gap 2 (~8.58s elapsed -> timer <= 16.5s) so courier reaches Roof 3 at 12s
    await waitUntilTimerAtMost(page, 16.5, 12_000)
    await touchLowerHalf(page, cdp, 320)

    // Backup activates at 12s -> pass backup at ~13.31s -> immediate loss
    await expect(parcelPill).toContainText('Parcel: Backup', { timeout: 6_000 })
    await expect(cardTitle).toHaveText('Run Failed', { timeout: 4_000 })
    await expect(page.locator('.ts-card-subtitle')).toContainText('Missed the backup parcel')

    // Retry lock: tap immediately (< 400ms) -> rejected, stay on Run Failed
    const retryBtn = page.locator('[data-action="retry"]')
    await retryBtn.tap({ force: true })
    await expect(cardTitle).toHaveText('Run Failed')

    // Wait past 400ms lock -> Retry becomes ready and resets run cleanly
    await expect(retryBtn).toContainText('Retry', { timeout: 1_500 })
    await page.waitForTimeout(100)
    await retryBtn.tap()
    await expect(pauseBtn).toBeVisible()
    await expect(parcelPill).toContainText('Parcel: Waiting')

    // Do nothing on fresh run -> fall into Gap 1 (~1.3s)
    await expect(cardTitle).toHaveText('Run Failed', { timeout: 4_000 })
    await expect(page.locator('.ts-card-subtitle')).toContainText('Fell off the rooftops')
    await page.screenshot({ path: path.join(ARTIFACTS_DIR, 'mobile-lost.png'), fullPage: true })

    await cdp.detach()
    expect(errors).toEqual([])
    await context.close()
  })

  test('desktop keyboard path: win full 24s run with primary parcel, steam boost, pause/resume, and R retry', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 720 },
    })
    const page = await context.newPage()
    const errors = attachErrorCollector(page)

    await page.goto('/')
    await expect(page.locator('#game canvas')).toBeVisible()
    await expect(page.locator('[data-action="start"]')).toBeVisible()
    await page.screenshot({ path: path.join(ARTIFACTS_DIR, 'desktop-menu.png'), fullPage: true })

    // Start via Enter key
    await page.keyboard.press('Enter')
    const pauseBtn = page.locator('[data-action="pause"]')
    const parcelPill = page.locator('.ts-parcel-pill')
    await expect(pauseBtn).toBeVisible()

    // Jump Gap 1 (roof-1 ends at ~1.04s elapsed -> timer <= 24.1s)
    await waitUntilTimerAtMost(page, 24.1, 4_000)
    await page.keyboard.down('Space')
    await page.waitForTimeout(260)
    await page.keyboard.up('Space')

    // Grab primary at x=2020 (~7.31s elapsed -> jump around 6.9s, timer <= 18.1s)
    await waitUntilTimerAtMost(page, 18.1, 10_000)
    await page.keyboard.down('Space')
    await page.waitForTimeout(320)
    await page.keyboard.up('Space')
    await expect(parcelPill).toContainText('Parcel: Carried', { timeout: 2_500 })
    await page.screenshot({ path: path.join(ARTIFACTS_DIR, 'desktop-playing.png'), fullPage: true })

    // Jump Gap 2 (~8.58s elapsed -> timer <= 16.5s)
    await waitUntilTimerAtMost(page, 16.5, 5_000)
    await page.keyboard.down('Space')
    await page.waitForTimeout(320)
    await page.keyboard.up('Space')

    // Watch for Steam Boost cue (~17.28s elapsed) and jump inside [0, 240) ms window
    await page.waitForFunction(
      () => {
        const el = document.querySelector('.ts-steam-pip')
        return el !== null && !el.classList.contains('ts-hidden')
      },
      undefined,
      { polling: 'raf', timeout: 12_000 },
    )
    await page.waitForTimeout(60)
    await page.keyboard.down('Space')
    await page.waitForTimeout(360)
    await page.keyboard.up('Space')

    // Quick Escape / P pause & resume test on Roof 4
    await page.waitForTimeout(1_200)
    await page.keyboard.press('Escape')
    const cardTitle = page.locator('#ts-card-title')
    await expect(cardTitle).toHaveText('Paused')
    await page.keyboard.press('KeyP')
    await expect(pauseBtn).toBeVisible()

    // Reach station before 25s deadline
    await expect(cardTitle).toHaveText('Delivered', { timeout: 10_000 })
    await page.screenshot({ path: path.join(ARTIFACTS_DIR, 'desktop-won.png'), fullPage: true })

    // Retry via R key after 400ms lock
    await page.waitForTimeout(450)
    await page.keyboard.press('KeyR')
    await expect(pauseBtn).toBeVisible()
    await expect(parcelPill).toContainText('Parcel: Waiting')

    expect(errors).toEqual([])
    await context.close()
  })

  test('start and resume recover on touch after click + blur before next frame', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    })
    const page = await context.newPage()
    const errors = attachErrorCollector(page)

    await page.goto('/')
    const startBtn = page.locator('[data-action="start"]')
    const pauseBtn = page.locator('[data-action="pause"]')
    const resumeBtn = page.locator('[data-action="resume"]')
    const cardTitle = page.locator('#ts-card-title')

    await expect(startBtn).toBeVisible()

    // Click Start and immediately dispatch blur before the next animation frame
    await page.evaluate(() => {
      const btn = document.querySelector<HTMLButtonElement>('[data-action="start"]')
      btn?.click()
      window.dispatchEvent(new Event('blur'))
    })
    await page.evaluate(
      () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    )
    await expect(startBtn).toBeVisible()

    // Next tap on Start works without keyboard
    await startBtn.tap()
    await expect(pauseBtn).toBeVisible()

    // Pause, then click Resume and immediately dispatch blur before the next frame
    await pauseBtn.tap()
    await expect(cardTitle).toHaveText('Paused')
    await expect(resumeBtn).toBeVisible()

    await page.evaluate(() => {
      const btn = document.querySelector<HTMLButtonElement>('[data-action="resume"]')
      btn?.click()
      window.dispatchEvent(new Event('blur'))
    })
    await page.evaluate(
      () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    )
    await expect(cardTitle).toHaveText('Paused')

    // Next tap on Resume works without keyboard
    await resumeBtn.tap()
    await expect(pauseBtn).toBeVisible()

    expect(errors).toEqual([])
    await context.close()
  })

  test('keeps Arcade Body center and Zone aligned across run, jump, pause, and retry via CDP', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 720 },
    })
    const page = await context.newPage()
    const cdp = await context.newCDPSession(page)
    await cdp.send('Runtime.enable')
    const errors = attachErrorCollector(page)

    const waitTwoFrames = async () => {
      await page.evaluate(
        () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
      )
    }

    const readPlayerBodyAndZone = async () => {
      await waitTwoFrames()
      const { result: protoObj } = await cdp.send('Runtime.evaluate', {
        expression: 'window.Phaser.Physics.Arcade.Body.prototype',
      })
      expect(protoObj.objectId).toBeTruthy()
      const { objects } = await cdp.send('Runtime.queryObjects', {
        prototypeObjectId: protoObj.objectId!,
      })
      const { result } = await cdp.send('Runtime.callFunctionOn', {
        objectId: objects.objectId!,
        functionDeclaration: `function () {
          return this
            .filter(function (b) { return b && b.gameObject && b.allowGravity; })
            .map(function (b) {
              return {
                cx: b.center.x,
                cy: b.center.y,
                zx: b.gameObject.x,
                zy: b.gameObject.y,
                vx: b.velocity.x,
                vy: b.velocity.y
              };
            });
        }`,
        returnByValue: true,
      })
      await cdp.send('Runtime.releaseObject', { objectId: objects.objectId! })
      await cdp.send('Runtime.releaseObject', { objectId: protoObj.objectId! })
      const bodies = result.value as Array<{
        cx: number
        cy: number
        zx: number
        zy: number
        vx: number
        vy: number
      }>
      expect(bodies.length).toBe(1)
      return bodies[0]!
    }

    const expectAligned = (snap: { cx: number; cy: number; zx: number; zy: number }) => {
      expect(Math.abs(snap.zx - snap.cx)).toBeLessThan(1e-6)
      expect(Math.abs(snap.zy - snap.cy)).toBeLessThan(1e-6)
    }

    await page.goto('/')
    await expect(page.locator('[data-action="start"]')).toBeVisible()

    // Menu state
    const onMenu = await readPlayerBodyAndZone()
    expect(onMenu.cx).toBeCloseTo(120, 4)
    expectAligned(onMenu)

    // Running state across multiple frames
    await page.locator('[data-action="start"]').click()
    await expect(page.locator('[data-action="pause"]')).toBeVisible()
    await page.waitForTimeout(300)
    for (let i = 0; i < 3; i++) {
      const running = await readPlayerBodyAndZone()
      expect(running.cx).toBeGreaterThan(150)
      expectAligned(running)
    }

    // Jumping state
    await page.keyboard.down('Space')
    await page.waitForTimeout(120)
    const airborne = await readPlayerBodyAndZone()
    expect(airborne.cy).toBeLessThan(onMenu.cy - 5)
    expectAligned(airborne)
    await page.keyboard.up('Space')

    // Paused state
    await page.locator('[data-action="pause"]').click()
    await expect(page.locator('#ts-card-title')).toHaveText('Paused')
    const pausedBefore = await readPlayerBodyAndZone()
    expectAligned(pausedBefore)
    await page.waitForTimeout(250)
    const pausedAfter = await readPlayerBodyAndZone()
    expect(pausedAfter.cx).toBeCloseTo(pausedBefore.cx, 6)
    expect(pausedAfter.cy).toBeCloseTo(pausedBefore.cy, 6)
    expectAligned(pausedAfter)

    // Resume and let run fall -> Retry -> verify reset & post-retry running alignment
    await page.locator('[data-action="resume"]').click()
    await expect(page.locator('#ts-card-title')).toHaveText('Run Failed', { timeout: 6_000 })
    const retryBtn = page.locator('[data-action="retry"]')
    await expect(retryBtn).toContainText('Retry', { timeout: 1_500 })
    await retryBtn.click()
    await expect(page.locator('[data-action="pause"]')).toBeVisible()

    const afterRetry = await readPlayerBodyAndZone()
    expect(afterRetry.cx).toBeGreaterThanOrEqual(120)
    expect(afterRetry.cx).toBeLessThan(180)
    expectAligned(afterRetry)

    await page.waitForTimeout(250)
    const postRetryRunning = await readPlayerBodyAndZone()
    expect(postRetryRunning.cx).toBeGreaterThan(afterRetry.cx + 20)
    expectAligned(postRetryRunning)

    await cdp.detach()
    expect(errors).toEqual([])
    await context.close()
  })

  test('steam boost window survives a pause longer than 240 ms in real Chromium', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 720 },
    })
    const page = await context.newPage()
    const errors = attachErrorCollector(page)

    await page.goto('/')
    await expect(page.locator('[data-action="start"]')).toBeVisible()
    await page.keyboard.press('Enter')

    // Gap 1
    await waitUntilTimerAtMost(page, 24.1, 4_000)
    await page.keyboard.down('Space')
    await page.waitForTimeout(260)
    await page.keyboard.up('Space')

    // Primary parcel
    await waitUntilTimerAtMost(page, 18.1, 10_000)
    await page.keyboard.down('Space')
    await page.waitForTimeout(320)
    await page.keyboard.up('Space')
    await expect(page.locator('.ts-parcel-pill')).toContainText('Parcel: Carried', { timeout: 2_500 })

    // Gap 2
    await waitUntilTimerAtMost(page, 16.5, 5_000)
    await page.keyboard.down('Space')
    await page.waitForTimeout(320)
    await page.keyboard.up('Space')

    // Wait for Steam Boost cue, pause immediately for 350 ms (> 240 ms), resume, and boost across Gap 3
    await page.waitForFunction(
      () => {
        const el = document.querySelector('.ts-steam-pip')
        return el !== null && !el.classList.contains('ts-hidden')
      },
      undefined,
      { polling: 'raf', timeout: 12_000 },
    )
    await page.keyboard.press('KeyP')
    const cardTitle = page.locator('#ts-card-title')
    await expect(cardTitle).toHaveText('Paused')
    await page.waitForTimeout(350)
    await page.keyboard.press('KeyP')
    await expect(page.locator('[data-action="pause"]')).toBeVisible()

    await page.keyboard.down('Space')
    await page.waitForTimeout(360)
    await page.keyboard.up('Space')

    await expect(cardTitle).toHaveText('Delivered', { timeout: 10_000 })
    expect(errors).toEqual([])
    await context.close()
  })
})
