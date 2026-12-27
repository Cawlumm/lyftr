import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.SITE_PORT ?? 4329);

// The ten checks run against the built site: `npm run build` first.
export default defineConfig({
  testDir: './tests',
  workers: 1,
  forbidOnly: !!process.env.CI,
  reporter: 'list',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: `http://localhost:${PORT}`,
    launchOptions: process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
  },
  // --ignore-lock keeps the server in the foreground (Astro backgrounds it for agents).
  webServer: { command: `npx astro preview --port ${PORT} --ignore-lock`, url: `http://localhost:${PORT}`, reuseExistingServer: !process.env.CI },
});
