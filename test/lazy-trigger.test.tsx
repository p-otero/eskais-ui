import { act, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import { renderToString } from "react-dom/server"
import { describe, expect, test, vi } from "vitest"

import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { LoadStart, lazyModule, type LazyModule } from "@/components/ui/use-lazy-module"
import { useLazyTrigger } from "@/components/ui/use-lazy-trigger"

const parts = { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger }
type Parts = typeof parts

function pending() {
  const { promise, resolve, reject } = Promise.withResolvers<Parts>()
  const importModule = vi.fn(() => promise)
  const module = lazyModule(importModule, { start: LoadStart.used })
  const arrive = () =>
    act(async () => {
      resolve(parts)
      await module.load()
    })
  return { module, importModule, arrive, reject }
}

function RowMenu({ module, onFailed }: { module: LazyModule<Parts>; onFailed?: () => void }) {
  const { loaded, pressed, trigger } = useLazyTrigger(module, { opensMenu: true, ...(onFailed ? { onFailed } : {}) })
  if (loaded === undefined)
    return (
      <Button aria-haspopup="menu" {...trigger}>
        Actions
      </Button>
    )
  return (
    <loaded.DropdownMenu defaultOpen={pressed}>
      <loaded.DropdownMenuTrigger>Actions</loaded.DropdownMenuTrigger>
      <loaded.DropdownMenuContent>
        <loaded.DropdownMenuItem value="edit">Edit</loaded.DropdownMenuItem>
      </loaded.DropdownMenuContent>
    </loaded.DropdownMenu>
  )
}

const button = () => screen.getByRole("button", { name: "Actions" })

describe("useLazyTrigger", () => {
  test("a press before the menu is here opens it once it is, and closing it gives the button the focus", async () => {
    const user = userEvent.setup({ delay: null })
    const { module, importModule, arrive } = pending()
    render(<RowMenu module={module} />)
    expect(importModule).not.toHaveBeenCalled()
    await user.click(button())
    expect(importModule).toHaveBeenCalledOnce()
    expect(button().getAttribute("aria-busy")).toBe("true")
    expect(screen.queryByRole("menu")).toBeNull()
    await arrive()
    expect(await screen.findByRole("menuitem", { name: "Edit" })).toBeTruthy()
    await user.keyboard("{Escape}")
    expect(document.activeElement).toBe(button())
  })

  test("the keyboard opens it too, and a focused button keeps the focus while the menu loads", async () => {
    const user = userEvent.setup({ delay: null })
    const { module, arrive } = pending()
    render(<RowMenu module={module} />)
    await user.tab()
    const focused = button()
    expect(document.activeElement).toBe(focused)
    await arrive()
    expect(document.activeElement).toBe(focused)
    await user.keyboard("{ArrowDown}")
    expect(await screen.findByRole("menuitem", { name: "Edit" })).toBeTruthy()
  })

  test("the menu takes the button's place once it's here and nobody is on it", async () => {
    const { module, arrive } = pending()
    render(<RowMenu module={module} />)
    const standIn = button()
    void module.load()
    await arrive()
    expect(standIn.isConnected).toBe(false)
    expect(button().getAttribute("aria-haspopup")).toBe("menu")
    expect(screen.queryByRole("menu")).toBeNull()
  })

  test("an agent's press waits for the menu", async () => {
    const { module, importModule, arrive } = pending()
    render(<RowMenu module={module} />)
    const agent = createAgent()
    const press = agent.act({ steps: [{ ref: "Actions", action: "press" }] })
    await waitFor(() => expect(importModule).toHaveBeenCalled())
    await arrive()
    const result = await act(() => press)
    expect(result.ok, result.error?.message).toBe(true)
    expect(await screen.findByRole("menuitem", { name: "Edit" })).toBeTruthy()
  })

  test("a menu that couldn't load says so, and the next press asks for it again", async () => {
    const user = userEvent.setup({ delay: null })
    let online = false
    const module = lazyModule(() => (online ? Promise.resolve(parts) : Promise.reject(new Error("offline"))), {
      start: LoadStart.used,
    })
    const onFailed = vi.fn()
    render(<RowMenu module={module} onFailed={onFailed} />)
    await user.click(button())
    await waitFor(() => expect(onFailed).toHaveBeenCalledOnce())
    expect(button().getAttribute("aria-busy")).toBeNull()
    online = true
    await user.click(button())
    expect(await screen.findByRole("menuitem", { name: "Edit" })).toBeTruthy()
  })

  test("the server draws the button without waiting for the menu", () => {
    const { module, importModule } = pending()
    expect(renderToString(<RowMenu module={module} />)).toContain("Actions")
    expect(importModule).not.toHaveBeenCalled()
  })
})
