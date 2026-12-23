import { act, render, screen } from "@testing-library/react"
import { Suspense, type ReactNode } from "react"
import { hydrateRoot } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { afterEach, expect, test, vi } from "vitest"

import {
  LazyStatus,
  LoadStart,
  lazyModule,
  loadLazyModules,
  useDeclaredModule,
  type LazyModule,
} from "@/components/ui/use-lazy-module"

type Words = { text: string }

function pending() {
  const answer = Promise.withResolvers<Words>()
  const importModule = vi.fn(() => answer.promise)
  const module = lazyModule(importModule, { start: LoadStart.used })
  const arrive = () =>
    act(async () => {
      answer.resolve({ text: "Tools" })
      await module.load()
    })
  return { module, importModule, arrive }
}

function Tools({ module }: { module: LazyModule<Words> }) {
  const { status, part } = useDeclaredModule(module)
  if (status === LazyStatus.failed) return <p>Failed</p>
  return part === undefined ? <i data-testid="place" /> : <p>{part.text}</p>
}

const screenWith = (tools: ReactNode) => (
  <Suspense fallback="Blank">
    <h1>Orders</h1>
    {tools}
  </Suspense>
)

afterEach(() => {
  document.body.replaceChildren()
})

test("a part whose module is already here draws in the first render, with no place before it", async () => {
  const module = lazyModule(() => Promise.resolve({ text: "Tools" }), { start: LoadStart.used })
  await loadLazyModules()
  const places = vi.fn()
  const observer = new MutationObserver((records) => {
    for (const { addedNodes } of records)
      for (const node of addedNodes) if (node instanceof Element && node.querySelector("[data-testid=place]")) places()
  })
  observer.observe(document.body, { childList: true, subtree: true })
  render(screenWith(<Tools module={module} />))
  expect(screen.getByText("Tools")).toBeTruthy()
  await act(() => Promise.resolve())
  expect(places).not.toHaveBeenCalled()
  observer.disconnect()
})

test("the screen around a part that loads is in the first commit, never behind the Suspense's fallback", async () => {
  const { module, importModule, arrive } = pending()
  render(screenWith(<Tools module={module} />))
  expect(importModule).toHaveBeenCalledOnce()
  expect(screen.getByRole("heading", { name: "Orders" })).toBeTruthy()
  expect(screen.getByTestId("place")).toBeTruthy()
  expect(screen.queryByText("Blank")).toBeNull()
  const heading = screen.getByRole("heading")
  await arrive()
  expect(screen.getByText("Tools")).toBeTruthy()
  expect(screen.getByRole("heading")).toBe(heading)
})

test("hydration keeps the part the server drew until its module is here", async () => {
  const server = pending()
  await server.arrive()
  const container = document.createElement("div")
  container.innerHTML = renderToString(screenWith(<Tools module={server.module} />))
  document.body.append(container)
  const drawn = container.querySelector("p")
  expect(drawn?.textContent).toBe("Tools")

  const client = pending()
  const onRecoverableError = vi.fn()
  const root = await act(async () =>
    hydrateRoot(container, screenWith(<Tools module={client.module} />), { onRecoverableError }),
  )
  expect(container.querySelector("p")).toBe(drawn)
  expect(container.querySelector("[data-testid=place]")).toBeNull()
  await client.arrive()
  expect(container.querySelector("p")).toBe(drawn)
  expect(onRecoverableError).not.toHaveBeenCalled()
  act(() => {
    root.unmount()
  })
})

test("a part whose module couldn't load says so, and asks again only when something retries", async () => {
  const importModule = vi.fn<() => Promise<Words>>().mockRejectedValue(new Error("offline"))
  const module = lazyModule(importModule, { start: LoadStart.used })
  const { rerender } = render(<Tools module={module} />)
  expect(await screen.findByText("Failed")).toBeTruthy()
  const asked = importModule.mock.calls.length
  rerender(<Tools module={module} />)
  expect(importModule).toHaveBeenCalledTimes(asked)
  importModule.mockResolvedValue({ text: "Tools" })
  await act(() => module.load())
  expect(screen.getByText("Tools")).toBeTruthy()
})
