import { defineConfig, devices } from '@playwright/test';
import { existsSync } from 'node:fs';

// Use the preinstalled Chromium when present (cloud/CI images), otherwise Playwright's own download.
const executablePath = process.env.PW_CHROMIUM ?? (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined);

export default defineConfig({
  testDir: './tests/e2e',
  workers: 1,
  timeout: 240_000,
  expect: { timeout: 20_000 },
  use: {
    baseURL: 'http://127.0.0.1:5188',
    trace: 'off',
    screenshot: 'only-on-failure',
    launchOptions: { executablePath, args: ['--use-gl=angle', '--ignore-gpu-blocklist'] },
  },
  webServer: { command: 'npm run dev', url: 'http://127.0.0.1:5188', reuseExistingServer: !process.env.CI, timeout: 30_000 },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 720 } }, testIgnore: /mobile/ },
    { name: 'mobile', use: { ...devices['Pixel 7'], defaultBrowserType: 'chromium' }, testMatch: /mobile/ },
  ],
});
