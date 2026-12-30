// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { useFilePicker } from "../../src/native/bridge/hooks"

// The picker of a browser, which the Mac app uses too.

let input: HTMLInputElement
beforeEach(() => {
    vi.spyOn(console, "log").mockImplementation(() => {})
    vi.spyOn(console, "error").mockImplementation(() => {})
    URL.createObjectURL = vi.fn(() => "blob:x")
    vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(function (this: HTMLInputElement) {
        input = this
    })
})
afterEach(() => vi.restoreAllMocks())

const file = (name: string, size: number) => new File([new Uint8Array(size)], name, { type: "image/png" })
const choose = (files: File[]) =>
    act(() => {
        Object.defineProperty(input, "files", { value: files, configurable: true })
        input.onchange!(new Event("change"))
    })

it("hands out the files that were picked, until they are cleared", async () => {
    const { result } = renderHook(() => useFilePicker())
    await expect(result.current.getFileObject()).rejects.toThrow("pick a file first")
    act(() => result.current.pickFile({ mimeType: "image/*", multiple: true }))
    expect(input).toMatchObject({ accept: "image/*", multiple: true })
    const files = [file("a.png", 1), file("b.png", 2)]
    choose(files)
    expect(result.current.data).toMatchObject({ count: 2, totalSize: 3 })
    expect(result.current.canCreateFileObjects).toEqual([true, true])
    expect(await result.current.getFileObject(1)).toBe(files[1])
    expect(await result.current.getAllFileObjects()).toEqual(files)
    act(() => result.current.clear())
    await expect(result.current.getAllFileObjects()).rejects.toThrow("pick a file first")
})

it.each([
    [{ minFiles: 2 }, [1], "Select at least 2 file(s). You selected 1."],
    [{ maxFiles: 1 }, [1, 1], "You can select up to 1 file(s). You selected 2."],
    [{ minFileSize: 5 }, [6, 4], "File 2 is too small"],
    [{ maxFileSize: 5 }, [6], "File 1 exceeds maximum size"],
])("keeps to %o, like the pickers of the phones", (options, sizes, message) => {
    const { result } = renderHook(() => useFilePicker())
    act(() => result.current.pickFile(options))
    choose(sizes.map((size) => file("a.png", size)))
    expect(result.current.data).toBeNull()
    expect(result.current.error).toMatchObject({ cause: expect.stringContaining(message) })
})
