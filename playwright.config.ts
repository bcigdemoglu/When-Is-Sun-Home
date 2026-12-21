import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env["PORT"] ?? 3000);
/** The fake upstreams the SERVER's report asks in tests (`tests/upstream/server.ts`). */
const UPSTREAM_PORT = Number(process.env["UPSTREAM_PORT"] ?? 3999);
const isCI = Boolean(process.env["CI"]);

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 2 : 0,
  reporter: isCI ? [["github"], ["html", { open: "never" }]] : "list",
  timeout: 60_000,
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "off",
  },
  projects: [
    {
      name: "desktop",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: [
    {
      // The page's own requests are mocked in the browser (`fixtures.ts`); the
      // server's (the agent-facing report) go here instead of the internet.
      command: `pnpm exec tsx tests/upstream/server.ts ${UPSTREAM_PORT}`,
      url: `http://localhost:${UPSTREAM_PORT}/health`,
      reuseExistingServer: !isCI,
      timeout: 30_000,
    },
    {
      // CI tests the production build; locally we reuse a running dev server.
      command: isCI ? `pnpm start -p ${PORT}` : `pnpm dev -p ${PORT}`,
      url: `http://localhost:${PORT}`,
      reuseExistingServer: !isCI,
      timeout: 120_000,
      env: {
        ...process.env,
        SUN_UPSTREAM_ORIGIN: `http://localhost:${UPSTREAM_PORT}`,
        // Every test's request comes from one address: the per-client limit is raised here only.
        REPORT_RATE_LIMIT: "1000",
      },
    },
  ],
});
