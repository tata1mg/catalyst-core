import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import loadEnvironmentVariables from "../../src/scripts/loadEnvironmentVariables.js"

// The server and both Vite configs rebuild process.env from config.json and the
// keys the command lists in filterKeys. The values the command did set must
// come through exactly as they were; a key it listed without setting (the
// toolchain's CATALYST_VITE, on a default run) must stay out.

describe("loadEnvironmentVariables and the keys listed in filterKeys", () => {
    const saved = process.env
    let dir = ""

    afterEach(() => {
        process.env = saved
        if (dir) fs.rmSync(dir, { recursive: true, force: true })
    })

    /** Run it the way a child of build, start or serve runs it: a plain process.env, filterKeys set. */
    const load = async (config: object, env: Record<string, unknown>, filterKeys: string[]) => {
        dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "catalyst-load-env-")))
        fs.mkdirSync(path.join(dir, "config"))
        fs.writeFileSync(path.join(dir, "config", "config.json"), JSON.stringify(config))
        process.env = {
            src_path: dir,
            filterKeys: JSON.stringify(["src_path", ...filterKeys]),
            ...env,
        } as NodeJS.ProcessEnv
        await loadEnvironmentVariables()
        return process.env as Record<string, unknown>
    }

    // Typed values survive the swap on purpose (see the comment in the source).
    // null is an object to typeof, so it is stored as JSON, as it always was.
    it.each([
        ["an empty string", "", ""],
        ["a string", "value", "value"],
        ["zero", 0, 0],
        ["false", false, false],
        ["true", true, true],
        ["null", null, "null"],
        ["an object", { a: 1 }, '{"a":1}'],
    ])(
        "keeps %s exactly as the command set it, over config.json's value",
        async (_label, value, expected) => {
            const env = await load({ KEY: "from config" }, { KEY: value }, ["KEY"])
            expect(env.KEY).toStrictEqual(expected)
        }
    )

    it("leaves out a key the command listed but did not set, whatever config.json says", async () => {
        const env = await load({ KEY: "from config", OTHER: "kept" }, {}, ["KEY"])
        expect(Object.keys(env)).not.toContain("KEY")
        expect(Object.entries(env).filter(([, value]) => value === undefined)).toEqual([])
        // The keys it did not list still come from config.json.
        expect(env.OTHER).toBe("kept")
    })

    it("takes the keys it did not list from config.json, and everything already in the environment stays", async () => {
        const env = await load({ FROM_CONFIG: "yes", NESTED: { a: 1 } }, { ALREADY: "there" }, [])
        expect(env).toMatchObject({ FROM_CONFIG: "yes", NESTED: '{"a":1}', ALREADY: "there" })
    })
})
