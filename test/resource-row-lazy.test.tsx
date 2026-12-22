import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"
import { z } from "zod"

let online = true

// Spec: `vi.resetModules` gives each test modules nobody has loaded yet, as a browser that opens the page.
beforeEach(() => {
  vi.resetModules()
  vi.stubGlobal("requestIdleCallback", () => 0)
  online = true
  vi.doMock("@/components/ui/resource-row-menu", async (original) => {
    if (!online) throw new Error("offline")
    return original()
  })
})

afterEach(() => {
  cleanup()
  vi.doUnmock("@/components/ui/resource-row-menu")
  vi.unstubAllGlobals()
})

async function renderRow({ inline = false } = {}) {
  const { data, text } = await import("@/components/ui/fields")
  const { defineResource, memoryService } = await import("@eskais/app-sdk")
  const { DataLayer } = await import("@eskais/app-sdk/react")
  const { ResourceRowActions } = await import("@/components/ui/resource-row-actions")
  const { createDataClient } = await import("@/components/ui/server-data")
  const { ToastStack } = await import("@/components/ui/toast")
  const row = z.object({ id: z.number(), name: z.string() })
  const ada = { id: 1, name: "Ada" }
  const people = defineResource("people", {
    one: "Person",
    other: "People",
    service: memoryService<z.infer<typeof row>, number>(row, { rows: [ada] }),
    title: (person) => person.name,
    fields: { id: data(z.number()), name: text({ required: true }) },
  })
  render(
    <DataLayer client={createDataClient()}>
      <ResourceRowActions resource={people} row={ada} inline={inline} />
      <ToastStack />
    </DataLayer>,
  )
}

const more = () => screen.getByRole("button", { name: "Actions for Ada" })

describe("a row's actions before their menu is here", () => {
  test("the first press opens the menu, and Delete its confirmation, which gives the focus back", async () => {
    const user = userEvent.setup({ delay: null })
    await renderRow()
    await user.click(more())
    await user.click(await screen.findByRole("menuitem", { name: /Delete/ }))
    const dialog = await screen.findByRole("alertdialog")
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }))
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(more()))
  })

  test("the down arrow opens it from the keyboard, with the focus inside", async () => {
    const user = userEvent.setup({ delay: null })
    await renderRow()
    act(() => {
      more().focus()
    })
    await user.keyboard("{ArrowDown}")
    const menu = await screen.findByRole("menu")
    await waitFor(() => expect(document.activeElement).toBe(within(menu).getAllByRole("menuitem")[0]))
  })

  test("a menu that couldn't load says so in a notice, and the next press opens it", async () => {
    const user = userEvent.setup({ delay: null })
    online = false
    await renderRow()
    await user.click(more())
    expect(await screen.findByText(/wrong|failed|couldn/iu)).toBeTruthy()
    online = true
    await user.click(more())
    expect(await screen.findByRole("menuitem", { name: /Delete/ })).toBeTruthy()
  })

  test("a button in the row opens its confirmation once it's here", async () => {
    const user = userEvent.setup({ delay: null })
    await renderRow({ inline: true })
    await user.click(screen.getByRole("button", { name: /Delete/ }))
    expect(await screen.findByRole("alertdialog")).toBeTruthy()
  })
})
