import { act } from "@testing-library/react"
import { hydrateRoot, type Root } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { afterEach, expect, test, vi } from "vitest"

import { DjBooth } from "@/components/ui/dj-booth"

vi.mock("@/components/ui/dj-booth-engine", async (load) => ({
  ...(await load<typeof import("@/components/ui/dj-booth-engine")>()),
  createDjEngine: () => ({
    context: Object.assign(new EventTarget(), { state: "suspended" }),
    now: () => 0,
    read: () => 0,
    beat: () => null,
    deck: () => ({ track: null, needleDown: false }),
    dispose: () => Promise.resolve(),
    listen: () => ({ peak: -120, low: -120, mid: -120, high: -120, limiting: 0 }),
    view: () => null,
  }),
}))

const booth = <DjBooth aria-label="Booth" crate={[]} voice={false} />

let root: Root | null = null

afterEach(() => {
  act(() => root?.unmount())
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

test("a server's booth hydrates in a browser that records, opens folders and fills the screen", () => {
  vi.stubGlobal("MediaRecorder", undefined)
  const container = document.createElement("div")
  document.body.append(container)
  container.innerHTML = renderToString(booth)
  expect(container.querySelector('button[aria-label="Record the set"]')).toBeNull()

  vi.stubGlobal("MediaRecorder", Object.assign(vi.fn(), { isTypeSupported: () => true }))
  vi.stubGlobal("showDirectoryPicker", vi.fn())
  Object.defineProperty(document, "fullscreenEnabled", { value: true, configurable: true })
  const recovered = vi.fn()
  act(() => {
    root = hydrateRoot(container, booth, { onRecoverableError: recovered })
  })

  expect(recovered).not.toHaveBeenCalled()
  expect(container.querySelector('button[aria-label="Record the set"]')).not.toBeNull()
  Reflect.deleteProperty(document, "fullscreenEnabled")
})
