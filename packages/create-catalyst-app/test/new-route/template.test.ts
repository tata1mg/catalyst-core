// The files the new-route codemod writes (codemod/new-route/template.js).
const jscodeshift: any = require("jscodeshift")
const template: Record<string, (args: object) => void> = require("../../codemod/new-route/template.js")
const fs: typeof import("fs") = require("fs")
const os: typeof import("os") = require("os")
const path: typeof import("path") = require("path")

let containersDir: string
beforeEach(() => {
    vi.spyOn(console, "log").mockImplementation(() => {})
    containersDir = fs.mkdtempSync(path.join(os.tmpdir(), "cca-new-route-"))
    fs.mkdirSync(path.join(containersDir, "About"))
})
afterEach(() => {
    vi.restoreAllMocks()
    fs.rmSync(containersDir, { recursive: true, force: true })
})

const read = (file: string) => fs.readFileSync(path.join(containersDir, "About", file), "utf8")
const args = () => ({ componentName: "About", containersDir, reducerName: "about" })

describe("new-route templates", () => {
    it("writes a page component that parses", () => {
        template.createNewComponent(args())
        const page = read("About.js")
        jscodeshift(page)
        expect(page).toContain("export default About")
    })

    // Using the binding being declared as its own name throws at module load.
    it("names the RTK slice with a string", () => {
        template.createRTKReducerFile(args())
        const reducer = read("reducer.js")
        jscodeshift(reducer)
        expect(reducer).toContain('name: "aboutReducer"')
    })

    it("prefixes the Redux action types with a string", () => {
        template.createReduxActionFile(args())
        template.createReduxReducerFile(args())
        const actions = read("actions.js")
        jscodeshift(actions)
        jscodeshift(read("reducer.js"))
        expect(actions).toContain('createActionTypes("aboutActions", ["REDUX_TEST"])')
    })
})
