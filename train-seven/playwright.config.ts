import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chromium, defineConfig } from '@playwright/test'

function resolveExecutablePath(): string | undefined {
  const defaultPath = chromium.executablePath()
  if (fs.existsSync(defaultPath)) return defaultPath

  const cacheDir = path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright')
  if (!fs.existsSync(cacheDir)) return undefined
  const entries = fs.readdirSync(cacheDir).sort().reverse()
  for (const dir of entries) {
    const shell = path.join(
      cacheDir,
      dir,
      'chrome-headless-shell-mac-arm64',
      'chrome-headless-shell',
    )
    if (fs.existsSync(shell)) return shell
    const app = path.join(
      cacheDir,
      dir,
      'chrome-mac-arm64',
      'Google Chrome for Testing.app',
      'Contents',
      'MacOS',
      'Google Chrome for Testing',
    )
    if (fs.existsSync(app)) return app
  }
  return undefined
}

const executablePath = resolveExecutablePath()

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: {
    timeout: 15_000,
  },
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    ...(executablePath ? { launchOptions: { executablePath } } : {}),
  },
  webServer: {
    command: 'npm run preview',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: false,
    timeout: 30_000,
  },
})
