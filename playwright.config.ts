import { defineConfig, devices } from '@playwright/test'
import { BACKEND_URL } from './tests/e2e/fakeBackend.js'

const PORT = 4179
/** Built apart from `dist`, so a test build can never be deployed by mistake. */
const SITE = '../test-results/site'
/** CI downloads Chromium; on a Mac the installed Chrome is used, with a fresh profile for every test. */
const channel = process.env.CI ? undefined : 'chrome'

export default defineConfig({
  testDir: 'tests/e2e',
  outputDir: 'test-results/output',
  fullyParallel: true,
  timeout: 30_000,
  expect: { timeout: 7_000 },
  forbidOnly: !!process.env.CI,
  workers: process.env.CI ? 2 : 4,
  use: { baseURL: `http://localhost:${PORT}`, timezoneId: 'America/Chicago', locale: 'en-US', actionTimeout: 7_000, trace: 'retain-on-failure' },
  projects: [
    { name: 'phone', use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 }, channel } },
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 844 }, channel } },
  ],
  webServer: {
    command: `npx vite build --outDir ${SITE} && npx vite preview --outDir ${SITE} --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    env: { VITE_SUPABASE_URL: BACKEND_URL, VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_invented_for_tests' },
    reuseExistingServer: false,
  },
})
