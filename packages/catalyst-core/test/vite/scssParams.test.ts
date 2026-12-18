import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { fontUrl, imageUrl } from "../../src/vite/scssParams.js"

beforeEach(() => {
    vi.stubEnv("PUBLIC_STATIC_ASSET_URL", "https://assets.example.test")
    vi.stubEnv("PUBLIC_STATIC_ASSET_PATH", "/app/static/")
})

afterEach(() => {
    vi.unstubAllEnvs()
})

it("builds the image URL from the public asset origin and path", () => {
    expect(imageUrl()).toBe("https://assets.example.test/app/static/images/")
})

it("builds the font URL from the public asset origin and path", () => {
    expect(fontUrl()).toBe("https://assets.example.test/app/static/fonts/")
})
