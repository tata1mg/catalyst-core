import { defineConfig } from "vitest/config"

export default defineConfig({
    test: {
        globals: true,
        include: ["test/**/*.test.ts"],
        // scenarios.test.ts breaks and rewrites this app, package.json included,
        // while the other files load from it.
        fileParallelism: false,
    },
})
