import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "frontend/tests",
  workers: 1,
  retries: 0,
  timeout: 30000,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:8811",
    viewport: { width: 1440, height: 1000 },
    reducedMotion: "reduce",
    launchOptions: { chromiumSandbox: process.env.GITHUB_ACTIONS !== "true" },
  },
  webServer: {
    command: "node scripts/stack.mjs --test",
    url: "http://127.0.0.1:8811/api/health",
    timeout: 60000,
    reuseExistingServer: false,
    gracefulShutdown: { signal: "SIGTERM", timeout: 20000 },
  },
});
