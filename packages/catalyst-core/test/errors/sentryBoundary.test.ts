// @vitest-environment jsdom
import { createElement } from "react"
import { render } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"

afterEach(() => vi.restoreAllMocks())

it("shows the fallback, and reports nothing, in an app that did not install Sentry", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {})
    vi.spyOn(console, "error").mockImplementation(() => {})
    const { ErrorBoundary, captureException, captureMessage, addBreadcrumb } =
        await import("../../src/sentry")
    const Broken = (): null => {
        throw new Error("broken page")
    }
    const { container } = render(
        createElement(
            ErrorBoundary,
            { fallback: createElement("p", null, "Try again") },
            createElement(Broken)
        )
    )
    expect(container.textContent).toBe("Try again")
    expect(() => {
        captureException(new Error("mine"))
        captureMessage("hello")
        addBreadcrumb({ message: "step" })
    }).not.toThrow()
})
