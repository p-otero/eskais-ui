import { act, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import { Component, useState, type ReactNode } from "react"
import { hydrateRoot } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { afterEach, describe, expect, it, vi } from "vitest"

import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { LazyPart } from "@/components/ui/lazy-part"
import { lazyModule, useLazyModule, type LazyModule } from "@/components/ui/use-lazy-module"

const panel = { title: "Ready" }
type Panel = typeof panel

function pending() {
  const { promise, resolve, reject } = Promise.withResolvers<Panel>()
  const importModule = vi.fn(() => promise)
  return { module: lazyModule(importModule), importModule, resolve, reject }
}

function OrderDialog({ module }: { module: LazyModule<Panel> }) {
  return (
    <LazyPart module={module} trigger="New order">
      {({ title }, dialog) => (
        <Dialog {...dialog}>
          <DialogTrigger>New order</DialogTrigger>
          <DialogContent>
            <DialogTitle>{title}</DialogTitle>
          </DialogContent>
        </Dialog>
      )}
    </LazyPart>
  )
}

function HtmlPanel({ module }: { module: LazyModule<Panel> }) {
  const loaded = useLazyModule(module)
  const [title] = useState(() => loaded?.title)
  return <p>{title}</p>
}

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  override render() {
    return this.state.failed ? "Failed" : this.props.children
  }
}

afterEach(() => {
  document.body.replaceChildren()
})

describe("lazyModule", () => {
  it("asks for the module as it's defined, once", async () => {
    const { module, importModule, resolve } = pending()
    expect(importModule).toHaveBeenCalledOnce()
    expect(module.loaded()).toBeUndefined()
    resolve(panel)
    await expect(module.load()).resolves.toBe(panel)
    expect(module.loaded()).toBe(panel)
    expect(importModule).toHaveBeenCalledOnce()
  })

  it("loads again after a failure, once something needs it", async () => {
    const importModule = vi
      .fn<() => Promise<Panel>>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(panel)
    const module = lazyModule(importModule)
    await expect(module.load()).rejects.toThrow("offline")
    render(<LazyPart module={module}>{({ title }) => title}</LazyPart>)
    expect(await screen.findByText("Ready")).toBeTruthy()
    expect(importModule).toHaveBeenCalledTimes(2)
  })
})

describe("LazyPart", () => {
  it("draws at once what has loaded", async () => {
    const { module, resolve } = pending()
    resolve(panel)
    await module.load()
    const { container } = render(<LazyPart module={module}>{({ title }) => title}</LazyPart>)
    expect(container.textContent).toBe("Ready")
  })

  it("opens what its trigger asked for before the module was here", async () => {
    const { module, resolve } = pending()
    render(<OrderDialog module={module} />)
    const trigger = screen.getByRole("button", { name: "New order" })
    expect(trigger.getAttribute("aria-haspopup")).toBe("dialog")
    await userEvent.click(trigger)
    expect(screen.queryByRole("dialog")).toBeNull()
    await act(async () => {
      resolve(panel)
      await module.load()
    })
    expect(await screen.findByRole("dialog", { name: "Ready" })).toBeTruthy()
  })

  it("gives an agent the dialog it asked for before the module was here", async () => {
    const { module, resolve } = pending()
    render(<OrderDialog module={module} />)
    const pressed = await act(() => createAgent().act({ steps: [{ ref: "New order", action: "press" }] }))
    expect(pressed).toMatchObject({ ok: true })
    await act(async () => {
      resolve(panel)
      await module.load()
    })
    expect(await screen.findByRole("dialog", { name: "Ready" })).toBeTruthy()
  })

  it("hands a load that failed twice to the error boundary", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {})
    const module = lazyModule<Panel>(() => Promise.reject(new Error("offline")))
    render(
      <Boundary>
        <LazyPart module={module}>{({ title }) => title}</LazyPart>
      </Boundary>,
    )
    expect(await screen.findByText("Failed")).toBeTruthy()
    quiet.mockRestore()
  })

  it("leaves a button for a dialog in the server's HTML, so hydration doesn't wait for its module", async () => {
    const server = pending()
    server.resolve(panel)
    await server.module.load()
    const container = document.createElement("div")
    container.innerHTML = renderToString(<OrderDialog module={server.module} />)
    document.body.append(container)
    expect(container.querySelector("button")?.textContent).toBe("New order")

    const client = pending()
    const onRecoverableError = vi.fn()
    const root = await act(async () =>
      hydrateRoot(container, <OrderDialog module={client.module} />, { onRecoverableError }),
    )
    await userEvent.click(screen.getByRole("button", { name: "New order" }))
    await act(async () => {
      client.resolve(panel)
      await client.module.load()
    })
    expect(await screen.findByRole("dialog", { name: "Ready" })).toBeTruthy()
    expect(onRecoverableError).not.toHaveBeenCalled()
    act(() => {
      root.unmount()
    })
  })

  it("is in the server's HTML, which hydration keeps until the module is here", async () => {
    const server = pending()
    server.resolve(panel)
    await server.module.load()
    const html = renderToString(<HtmlPanel module={server.module} />)
    expect(html).toContain("<p>Ready</p>")

    const container = document.createElement("div")
    container.innerHTML = html
    document.body.append(container)
    const paragraph = container.querySelector("p")
    const client = pending()
    const onRecoverableError = vi.fn()
    const root = await act(async () =>
      hydrateRoot(container, <HtmlPanel module={client.module} />, {
        onRecoverableError,
      }),
    )
    expect(container.querySelector("p")).toBe(paragraph)
    await act(async () => {
      client.resolve(panel)
      await client.module.load()
    })
    expect(container.querySelector("p")).toBe(paragraph)
    expect(onRecoverableError).not.toHaveBeenCalled()
    act(() => {
      root.unmount()
    })
  })
})
