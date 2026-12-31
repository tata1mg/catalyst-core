// @ts-check
import { defineConfig, devices } from "@playwright/test"

export default defineConfig({
    testDir: "./tests",
    fullyParallel: true,
    forbidOnly: !!process.env.CI,
    retries: process.env.CI ? 2 : 0,
    workers: process.env.CI ? 1 : undefined,
    reporter: "html",
    use: {
        trace: "on-first-retry",
    },
    projects: [
        {
            name: "chromium",
            use: { ...devices["Desktop Chrome"] },
        },
    ],
    webServer: {
        // CATALYST_RUNTIME=bun serves the fixture on Bun (scripts/test-catalyst-core.sh).
        command: process.env.CATALYST_RUNTIME === "bun" ? "bun --bun run serve" : "npm run serve",
        url: "http://localhost:3005",
    },
})
