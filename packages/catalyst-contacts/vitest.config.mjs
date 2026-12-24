import { fileURLToPath } from "node:url"
import { defineConfig } from "vitest/config"

const core = (file) => fileURLToPath(new URL(`../catalyst-core/src/${file}`, import.meta.url))

export default defineConfig({
    resolve: {
        // The sources, so the tests never run against an old catalyst-core build.
        alias: {
            "catalyst-core/PluginBridge": core("PluginBridge.ts"),
            "catalyst-core/errors": core("errors/index.js"),
        },
    },
    test: {
        environment: "jsdom",
        include: ["test/**/*.test.ts"],
    },
})
