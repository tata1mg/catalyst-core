import { afterEach, describe, expect, it, vi } from "vitest"

// clientRouter hands what it is given to the app's preparedRoutes, which the redux and rtk
// templates use to build RouterDataProvider's fetcherArgs={{ store }}.

const preparedRoutes = vi.fn((_options: any) => [{ path: "/" }])
const createBrowserRouter = vi.fn((routes: any) => ({ routes }))

vi.mock("@catalyst/template/src/js/routes/utils", () => ({ preparedRoutes }))
vi.mock("react-router", () => ({ createBrowserRouter }))
vi.mock("../../src/offline/registerServiceWorker.js", () => ({ registerCatalystServiceWorker: vi.fn() }))

afterEach(() => {
    vi.clearAllMocks()
})

describe("clientRouter", () => {
    it("passes routerInitialState to preparedRoutes as before", async () => {
        const { default: clientRouter } = await import("../../src/router/ClientRouter.js")
        const routerInitialState = { "/": { data: 1 } }

        const router = clientRouter({ routerInitialState })

        expect(preparedRoutes).toHaveBeenCalledWith({ routerInitialState })
        expect(router).toEqual({ routes: [{ path: "/" }] })
    })

    it("forwards the store and any other property to preparedRoutes", async () => {
        const { default: clientRouter } = await import("../../src/router/ClientRouter.js")
        const store = { getState: () => ({}) }

        clientRouter({ store, routerInitialState: {}, extra: "x" })

        expect(preparedRoutes).toHaveBeenCalledWith({ store, routerInitialState: {}, extra: "x" })
    })
})
