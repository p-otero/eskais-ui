import { act, cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { z } from "zod"

let online = true
const editorAsked = vi.fn()

// Spec: `vi.resetModules` gives each test modules nobody has loaded yet, as a browser that opens the page.
beforeEach(() => {
  vi.resetModules()
  vi.stubGlobal("requestIdleCallback", () => 0)
  online = true
  editorAsked.mockClear()
  vi.doMock("@/components/ui/resource-cell-edit", async (original) => {
    editorAsked()
    if (!online) throw new Error("offline")
    return original()
  })
})

afterEach(() => {
  cleanup()
  vi.doUnmock("@/components/ui/resource-cell-edit")
  vi.unstubAllGlobals()
})

async function renderTable({ editable }: { editable: boolean }) {
  const { data, text } = await import("@/components/ui/fields")
  const { defineResource, memoryRouter, memoryService } = await import("@eskais/app-sdk")
  const { DataLayer } = await import("@eskais/app-sdk/react")
  const { ResourceTable } = await import("@/components/ui/resource-table")
  const { createDataClient } = await import("@/components/ui/server-data")
  const row = z.object({ id: z.number(), name: z.string(), city: z.string() })
  const service = memoryService<z.infer<typeof row>, number>(row, { rows: [{ id: 1, name: "Ada", city: "London" }] })
  const list = vi.spyOn(service, "list")
  const people = defineResource("people", {
    one: "Person",
    other: "People",
    service,
    title: (person) => person.name,
    fields: { id: data(z.number()), name: text({ required: true }), city: text({ column: { editable } }) },
  })
  await act(async () => {
    render(
      <DataLayer client={createDataClient()} router={memoryRouter("/people")}>
        <ResourceTable resource={people} />
      </DataLayer>,
    )
  })
  return list
}

test("a table with no editable column never asks for the editors", async () => {
  await renderTable({ editable: false })
  expect(await screen.findByText("London")).toBeTruthy()
  expect(editorAsked).not.toHaveBeenCalled()
})

test("a table that edits asks for its rows beside the editors, once, and its cells edit", async () => {
  const user = userEvent.setup({ delay: null })
  const list = await renderTable({ editable: true })
  await user.click(await screen.findByRole("button", { name: /City, Ada London/ }))
  expect(await screen.findByRole("textbox", { name: "City, Ada" })).toBeTruthy()
  expect(list).toHaveBeenCalledOnce()
})

test("editors that couldn't load say so over the rows, which read as they are, and a retry brings them", async () => {
  const user = userEvent.setup({ delay: null })
  online = false
  await renderTable({ editable: true })
  expect(await screen.findByText("London")).toBeTruthy()
  online = true
  await user.click(await screen.findByRole("button", { name: /try again|retry/iu }))
  await waitFor(() => expect(screen.getByRole("button", { name: /City, Ada London/ })).toBeTruthy())
})
