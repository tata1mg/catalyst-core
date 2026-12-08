// The new-route codemod's routes-file transform (codemod/new-route/transformers/
// createRoute.js). serverFetcher and clientFetcher only run for pages loaded
// with split(), so the new page must be registered that way.
const jscodeshift: any = require("jscodeshift")
const createRoute: (
    file: object,
    api: object,
    options: object
) => string = require("../../codemod/new-route/transformers/createRoute.js")
const fs: typeof import("fs") = require("fs")
const path: typeof import("path") = require("path")

const starterRoutes = fs.readFileSync(
    path.join(__dirname, "..", "..", "templates", "common", "src", "js", "routes", "index.js"),
    "utf8"
)
const PAGE = 'const About = split(() => import("@containers/About/About"))'

function transform(source: string, parser?: string): string {
    const j = parser ? jscodeshift.withParser(parser) : jscodeshift
    const output = createRoute(
        { path: "src/js/routes/index.js", source },
        { jscodeshift: j, stats: () => {}, report: () => {} },
        { routePath: "/about", componentName: "About" }
    )
    // Throws if the result is not valid code.
    j(output)
    return output
}

const count = (text: string, part: string) => text.split(part).length - 1

beforeEach(() => {
    vi.spyOn(console, "log").mockImplementation(() => {})
})
afterEach(() => {
    vi.restoreAllMocks()
})

describe("new-route createRoute transform", () => {
    // Both the JS and TS starters get this routes file from templates/common.
    it("registers the page with split() in the starter routes file, reusing its split import", () => {
        const output = transform(starterRoutes)
        expect(count(output, "import { split } from")).toBe(1)
        expect(output).toContain(PAGE)
        expect(output).not.toMatch(/import About from/)
        expect(output.indexOf(PAGE)).toBeLessThan(output.indexOf("const routes"))
        expect(output).toMatch(/path: "\/about",\s*end: true,\s*component: About/)
    })

    it("adds the split import when the file has no catalyst-core import", () => {
        const output = transform(
            'import Home from "@containers/Home/Home"\n\nconst routes = [{ path: "/", component: Home }]\n\nexport default routes\n'
        )
        expect(output).toContain('import { split } from "catalyst-core"')
        expect(output).toContain(PAGE)
    })

    it("merges split into an existing catalyst-core import instead of adding another", () => {
        const output = transform(
            'import { MetaTag } from "catalyst-core"\n\nconst routes = []\n\nexport default routes\n'
        )
        expect(output).toMatch(/import \{ MetaTag, split \} from "catalyst-core"/)
        expect(count(output, '"catalyst-core"')).toBe(1)
        expect(output).toContain(PAGE)
    })

    it("uses a renamed split import as is", () => {
        const output = transform(
            'import { split as lazy } from "catalyst-core"\n\nconst routes = []\n\nexport default routes\n'
        )
        expect(count(output, '"catalyst-core"')).toBe(1)
        expect(output).toContain('const About = lazy(() => import("@containers/About/About"))')
    })

    it("works on a TypeScript routes file with and without a split import", () => {
        const withSplit = transform(
            'import { split } from "catalyst-core"\nimport type { RouteObject } from "react-router-dom"\n\nexport const routes: RouteObject[] = []\n',
            "tsx"
        )
        expect(count(withSplit, "split }")).toBe(1)
        expect(withSplit).toContain(PAGE)
        expect(withSplit.indexOf(PAGE)).toBeLessThan(withSplit.indexOf("export const routes"))

        const withoutSplit = transform(
            'import type { RouteObject } from "react-router-dom"\n\nconst routes: RouteObject[] = []\n\nexport default routes\n',
            "tsx"
        )
        expect(withoutSplit).toMatch(/import \{ split \} from "catalyst-core"/)
        expect(withoutSplit).toContain(PAGE)
    })
})
