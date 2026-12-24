import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'tests',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  workers: 3,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: { actionTimeout: 20_000, baseURL: 'http://localhost:8080', locale: 'es-ES', timezoneId: 'Europe/Madrid', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [
    { name: 'android', use: { ...devices['Pixel 7'] }, testIgnore: /push\./ },
    { name: 'iphone', use: { ...devices['iPhone 15'] }, testMatch: /flow/ },
    { name: 'avisos', use: { browserName: 'firefox' }, testMatch: /push\./ },
  ],
});
