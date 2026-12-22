import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"

const { createSync } = require("tar") as typeof import("tar")
const { extractScaffoldArchive, extractMcpArchive } =
    require("../scripts/extractArchives.cjs") as typeof import("../scripts/extractArchives.cjs")

let tempDir: string
let destination: string

beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), "catalyst-archives-"))
    destination = join(tempDir, "output")
    mkdirSync(destination)
})

afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true })
})

function createFixture(files: Record<string, string>, root: string) {
    const source = join(tempDir, "source")
    for (const [name, content] of Object.entries(files)) {
        const file = join(source, name)
        mkdirSync(dirname(file), { recursive: true })
        writeFileSync(file, content)
    }
    const file = join(tempDir, "fixture.tgz")
    createSync({ file, cwd: source, gzip: true }, [root])
    return file
}

it("merges the selected template directories under the project name", () => {
    const commonCodeDirectory = "package/templates/common"
    const selectedTemplateCode = "package/templates/rtk-ts"
    const tailwindCodeDirectory = "package/templates/tailwind"
    const archive = createFixture(
        {
            [`${commonCodeDirectory}/src/common.ts`]: "common",
            [`${selectedTemplateCode}/src/index.ts`]: "selected",
            [`${tailwindCodeDirectory}/tailwind.config.js`]: "tailwind",
            "package/templates/none-js/unselected.js": "unselected",
        },
        "package"
    )

    extractScaffoldArchive(archive, destination, {
        subDirectoriesToExtract: [commonCodeDirectory, selectedTemplateCode, tailwindCodeDirectory],
        commonCodeDirectory,
        selectedTemplateCode,
        tailwindCodeDirectory,
        extractionDestination: "my-app",
    })

    const project = join(destination, "my-app")
    expect(readFileSync(join(project, "src/common.ts"), "utf8")).toBe("common")
    expect(readFileSync(join(project, "src/index.ts"), "utf8")).toBe("selected")
    expect(readFileSync(join(project, "tailwind.config.js"), "utf8")).toBe("tailwind")
    expect(existsSync(join(project, "unselected.js"))).toBe(false)
    expect(existsSync(join(destination, "package"))).toBe(false)
})

it("strips the MCP archive prefix and skips sibling directories", () => {
    const repoMcpDir = "catalyst-core-main/packages/catalyst-core/mcp_v2"
    const archive = createFixture(
        {
            [`${repoMcpDir}/setup.js`]: "setup",
            [`${repoMcpDir}/lib/server.js`]: "server",
            [`${repoMcpDir}-other/unselected.js`]: "unselected",
        },
        "catalyst-core-main"
    )

    extractMcpArchive(archive, destination, repoMcpDir)

    expect(readFileSync(join(destination, "setup.js"), "utf8")).toBe("setup")
    expect(readFileSync(join(destination, "lib/server.js"), "utf8")).toBe("server")
    expect(existsSync(join(destination, "unselected.js"))).toBe(false)
    expect(existsSync(join(destination, "mcp_v2"))).toBe(false)
})
