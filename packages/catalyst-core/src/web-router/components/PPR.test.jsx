/* global globalThis */
import React, { startTransition, Suspense, use, useLayoutEffect, useState } from "react"
import { hydrateRoot } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, render, screen } from "@testing-library/react"
import {
    PPRDynamic,
    PPRHydrationBoundary,
    PPRRenderProvider,
    PPRRouteBoundary,
    useIsPPRShell,
    usePPRPhase,
} from "./PPR.jsx"

function PhaseReader() {
    return (
        <p data-testid="phase">
            {String(usePPRPhase())}|{String(useIsPPRShell())}
        </p>
    )
}

afterEach(() => {
    delete window.__CATALYST_PPR__
})

describe("usePPRPhase / useIsPPRShell", () => {
    it("is null / false outside a PPR render", () => {
        render(<PhaseReader />)
        expect(screen.getByTestId("phase")).toHaveTextContent("null|false")
    })

    it("reports the phase set by PPRRenderProvider", () => {
        render(
            <PPRRenderProvider value={{ phase: "prerender" }}>
                <PhaseReader />
            </PPRRenderProvider>
        )
        expect(screen.getByTestId("phase")).toHaveTextContent("prerender|true")
    })
})

describe("PPRDynamic", () => {
    it("renders its children inline outside a PPR render", () => {
        render(
            <PPRDynamic fallback={<p>fallback</p>}>
                <p>per request</p>
            </PPRDynamic>
        )
        expect(screen.getByText("per request")).toBeInTheDocument()
        expect(screen.queryByText("fallback")).toBeNull()
    })

    it("keeps its children out of the shell while prerendering", () => {
        render(
            <PPRRenderProvider value={{ phase: "prerender" }}>
                <PPRDynamic fallback={<p>fallback</p>}>
                    <p>per request</p>
                </PPRDynamic>
            </PPRRenderProvider>
        )
        expect(screen.getByText("fallback")).toBeInTheDocument()
        expect(screen.queryByText("per request")).toBeNull()
    })

    it("renders its children when the shell resumes", () => {
        render(
            <PPRRenderProvider value={{ phase: "resume" }}>
                <PPRDynamic fallback={<p>fallback</p>}>
                    <p>per request</p>
                </PPRDynamic>
            </PPRRenderProvider>
        )
        expect(screen.getByText("per request")).toBeInTheDocument()
    })
})

describe("PPRRouteBoundary", () => {
    it("shows the fallback while prerendering", () => {
        render(
            <PPRRenderProvider value={{ phase: "prerender", routeData: Promise.resolve({}) }}>
                <PPRRouteBoundary fallback={<p>skeleton</p>}>{() => <p>app</p>}</PPRRouteBoundary>
            </PPRRenderProvider>
        )
        expect(screen.getByText("skeleton")).toBeInTheDocument()
        expect(screen.queryByText("app")).toBeNull()
    })

    it("renders the app with the route data once it resolves", async () => {
        const routeData = Promise.resolve({ user: "a" })
        await act(async () => {
            render(
                <PPRRenderProvider value={{ phase: "resume", routeData }}>
                    <PPRRouteBoundary fallback={<p>skeleton</p>}>
                        {(data) => <p>app for {data.user}</p>}
                    </PPRRouteBoundary>
                </PPRRenderProvider>
            )
            await routeData
        })
        expect(await screen.findByText("app for a")).toBeInTheDocument()
    })
})

describe("PPRHydrationBoundary", () => {
    it("renders children as they are on a classic response", () => {
        const { container } = render(
            <PPRHydrationBoundary>
                <p>root</p>
            </PPRHydrationBoundary>
        )
        expect(container.innerHTML).toBe("<p>root</p>")
    })

    it("wraps children in a Suspense boundary on a PPR response", () => {
        window.__CATALYST_PPR__ = true
        render(
            <PPRHydrationBoundary>
                <p>root</p>
            </PPRHydrationBoundary>
        )
        expect(screen.getByText("root")).toBeInTheDocument()
    })

    describe("hydrating a PPR response", () => {
        let previousActEnvironment
        beforeEach(() => {
            // Real scheduling: act() would flush the idle-priority pass too and hide the difference
            previousActEnvironment = globalThis.IS_REACT_ACT_ENVIRONMENT
            globalThis.IS_REACT_ACT_ENVIRONMENT = false
        })
        afterEach(() => {
            globalThis.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment
        })

        const hydratePPRPage = async () => {
            const order = []
            let duringRootTask = null
            // Its transition stands for any work less urgent than the app
            function OutsideBoundary() {
                const [updated, setUpdated] = useState(false)
                useLayoutEffect(() => {
                    order.push(updated ? "less urgent work" : "root commit")
                    if (updated) return
                    queueMicrotask(() => {
                        duringRootTask = [...order]
                    })
                    startTransition(() => setUpdated(true))
                }, [updated])
                return <span>header</span>
            }
            function InsideBoundary() {
                useLayoutEffect(() => {
                    order.push("boundary hydrated")
                }, [])
                return <p>page</p>
            }
            const container = document.createElement("div")
            container.innerHTML = renderToString(
                <>
                    <OutsideBoundary />
                    <Suspense fallback={null}>
                        <InsideBoundary />
                    </Suspense>
                </>
            )
            document.body.appendChild(container)
            const serverParagraph = container.querySelector("p")
            const recoverableErrors = []
            window.__CATALYST_PPR__ = true
            let root
            try {
                root = hydrateRoot(
                    container,
                    <>
                        <OutsideBoundary />
                        <PPRHydrationBoundary>
                            <InsideBoundary />
                        </PPRHydrationBoundary>
                    </>,
                    { onRecoverableError: (error) => recoverableErrors.push(error) }
                )
                await vi.waitFor(() => expect(order).toHaveLength(3))
                return {
                    duringRootTask,
                    order,
                    keptServerDom: container.querySelector("p") === serverParagraph,
                    recoverableErrors,
                }
            } finally {
                root?.unmount()
                container.remove()
            }
        }

        it("hydrates the boundary before less urgent work, in a task of its own, keeping the server DOM", async () => {
            const result = await hydratePPRPage()
            expect(result.duringRootTask).toEqual(["root commit"])
            expect(result.order).toEqual(["root commit", "boundary hydrated", "less urgent work"])
            expect(result.keptServerDom).toBe(true)
            expect(result.recoverableErrors).toEqual([])
        })

        it("keeps the server HTML while the app is still loading something", async () => {
            let arrive
            const late = new Promise((resolve) => {
                arrive = resolve
            })
            let hydrated
            const isHydrated = new Promise((resolve) => {
                hydrated = resolve
            })
            function Page() {
                const text = use(late)
                useLayoutEffect(() => hydrated(), [])
                return <p>{text}</p>
            }
            const container = document.createElement("div")
            container.innerHTML = renderToString(
                <Suspense fallback={null}>
                    <p>page</p>
                </Suspense>
            )
            document.body.appendChild(container)
            const serverParagraph = container.querySelector("p")
            window.__CATALYST_PPR__ = true
            const root = hydrateRoot(
                container,
                <PPRHydrationBoundary>
                    <Page />
                </PPRHydrationBoundary>
            )
            try {
                await new Promise((resolve) => setTimeout(resolve, 50))
                expect(container.textContent).toBe("page")
                arrive("page")
                await isHydrated
                expect(container.querySelector("p")).toBe(serverParagraph)
            } finally {
                root.unmount()
                container.remove()
            }
        })
    })
})

describe("warnIfPPRHydrationBoundaryMissing", () => {
    // The "boundary rendered" flag is module state, so each case loads a fresh copy of PPR.jsx.
    const freshPPR = async () => {
        vi.resetModules()
        return import("./PPR.jsx")
    }

    beforeEach(() => {
        vi.useFakeTimers()
        vi.spyOn(console, "error").mockImplementation(() => {})
    })
    afterEach(() => {
        vi.useRealTimers()
        vi.restoreAllMocks()
    })

    it("logs once on a PPR response whose root has no PPRHydrationBoundary", async () => {
        window.__CATALYST_PPR__ = true
        const { warnIfPPRHydrationBoundaryMissing } = await freshPPR()
        warnIfPPRHydrationBoundaryMissing(10)
        vi.advanceTimersByTime(10)
        expect(console.error).toHaveBeenCalledTimes(1)
        expect(console.error.mock.calls[0][0]).toContain("<PPRHydrationBoundary>")
    })

    it("stays quiet when the root rendered PPRHydrationBoundary", async () => {
        window.__CATALYST_PPR__ = true
        const PPR = await freshPPR()
        PPR.warnIfPPRHydrationBoundaryMissing(10)
        PPR.PPRHydrationBoundary({ children: null })
        vi.advanceTimersByTime(10)
        expect(console.error).not.toHaveBeenCalled()
    })

    it("does nothing on a classic response", async () => {
        const { warnIfPPRHydrationBoundaryMissing } = await freshPPR()
        warnIfPPRHydrationBoundaryMissing(10)
        vi.advanceTimersByTime(10)
        expect(console.error).not.toHaveBeenCalled()
    })
})
