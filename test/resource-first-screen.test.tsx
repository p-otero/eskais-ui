import { act, cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { z } from "zod"

const tools = [
  "filter-chips",
  "resource-cell-edit",
  "resource-column-menu",
  "resource-export-menu",
  "resource-filters",
  "resource-list",
  "resource-saved-views",
].map((name) => `@/components/ui/${name}`)

let arrive = () => {}

// Spec: `vi.resetModules` gives each test modules nobody has loaded yet, as a browser that opens the page, and each tool
// waits for `arrive`.
beforeEach(() => {
  vi.resetModules()
  vi.stubGlobal("requestIdleCallback", () => 0)
  const gate = Promise.withResolvers<undefined>()
  arrive = () => {
    gate.resolve(undefined)
  }
  for (const tool of tools)
    vi.doMock(tool, async (original) => {
      await gate.promise
      return original()
    })
})

afterEach(() => {
  cleanup()
  for (const tool of tools) vi.doUnmock(tool)
  vi.unstubAllGlobals()
})

async function shop() {
  const { choice, data, text } = await import("@/components/ui/fields")
  const { defineResource, defineValues, memoryRouter, memoryService } = await import("@eskais/app-sdk")
  const { defineBoard } = await import("@eskais/app-sdk/features")
  const { DataLayer } = await import("@eskais/app-sdk/react")
  const { createDataClient } = await import("@/components/ui/server-data")
  const { ResourcePage } = await import("@/components/ui/resource-page")
  const { ResourceBoard } = await import("@/components/ui/resource-board")
  const { createAgent } = await import("@ui-sdk/react/agent")
  const order = z.object({ id: z.number(), code: z.string(), status: z.enum(["open", "sent"]) })
  const service = memoryService<z.infer<typeof order>, number>(order, {
    rows: [
      { id: 1, code: "PO-1", status: "open" },
      { id: 2, code: "PO-2", status: "sent" },
    ],
  })
  const list = vi.spyOn(service, "list")
  const client = createDataClient()
  let askedWhileRendering: number | undefined
  const Probe = () => {
    askedWhileRendering ??= client.isFetching()
    return null
  }
  const orders = defineResource("orders", {
    one: "Order",
    other: "Orders",
    service,
    title: ({ code }) => code,
    fields: {
      id: data(z.number()),
      code: text({ required: true, column: { editable: true } }),
      status: choice(defineValues({ open: "Open", sent: "Sent" }), { required: true, filter: true }),
    },
  })
  const show = (content: React.ReactNode) =>
    render(
      <DataLayer client={client} router={memoryRouter("/orders")}>
        {content}
        <Probe />
      </DataLayer>,
    )
  return {
    agent: createAgent(),
    list,
    askedWhileRendering: () => askedWhileRendering,
    showPage: () => show(<ResourcePage resource={orders} columnMenu savedViews />),
    showBoard: () => show(<ResourceBoard board={defineBoard(orders, { groupBy: "status" })} filterUi="chips" />),
  }
}

const narrowScreen = () => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("47.5rem"),
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
}

test("a page draws its header at once and its rows with no tool here, asked for in the first render", async () => {
  const { showPage, askedWhileRendering, list } = await shop()
  showPage()
  expect(screen.getByRole("heading", { name: "Orders" })).toBeTruthy()
  expect(askedWhileRendering()).toBe(1)
  expect(await screen.findByText("PO-1")).toBeTruthy()
  expect(list).toHaveBeenCalledOnce()
})

test("a board asks for its cards in its first render, once, and shows them with no tool here", async () => {
  const { showBoard, askedWhileRendering, list } = await shop()
  showBoard()
  expect(askedWhileRendering()).toBe(1)
  expect(await screen.findByText("PO-1")).toBeTruthy()
  expect(list).toHaveBeenCalledOnce()
})

test("a phone asks for its cards beside the module that draws them, and once", async () => {
  narrowScreen()
  const { showPage, askedWhileRendering, list } = await shop()
  showPage()
  expect(screen.getByRole("heading", { name: "Orders" })).toBeTruthy()
  expect(askedWhileRendering()).toBe(1)
  await act(async () => {
    arrive()
  })
  expect(await screen.findByText("PO-1")).toBeTruthy()
  expect(list).toHaveBeenCalledOnce()
})

test("a person who reaches a tool before it's here keeps the focus on it, and its press opens it", async () => {
  const user = userEvent.setup({ delay: null })
  const { showPage } = await shop()
  showPage()
  await screen.findByText("PO-1")
  const columns = screen.getByRole("button", { name: "Columns" })
  act(() => {
    columns.focus()
  })
  await act(async () => {
    arrive()
  })
  await screen.findByRole("button", { name: "Add filter: Status" })
  expect(document.activeElement).toBe(columns)
  await user.keyboard("{Enter}")
  expect(await screen.findByRole("menuitemcheckbox", { name: "Status" })).toBeTruthy()
})

test("a tool pressed before it's here opens once it comes", async () => {
  const user = userEvent.setup({ delay: null })
  const { showPage } = await shop()
  showPage()
  await user.click(screen.getByRole("button", { name: "Columns" }))
  expect(screen.queryByRole("menuitemcheckbox", { name: "Status" })).toBeNull()
  await act(async () => {
    arrive()
  })
  expect(await screen.findByRole("menuitemcheckbox", { name: "Status" })).toBeTruthy()
})

test("an agent finds the page's data, filters and columns with no tool here, and an edit waits for its editor", async () => {
  const { agent, showPage } = await shop()
  showPage()
  await screen.findByText("PO-1")
  const seen = JSON.stringify(agent.snapshot())
  for (const part of ["PO-1", "Columns", "clearFilters", "editCell"]) expect(seen).toContain(part)
  const table = agent.snapshot().find((entry) => entry.label === "Orders list")
  const edit = agent.act({ steps: [{ ref: table!.ref, action: "editCell", args: ["1", "code", "PO-9"] }] })
  arrive()
  await expect(edit).resolves.toMatchObject({ ok: true })
  await waitFor(() => expect(screen.getByText("PO-9")).toBeTruthy())
})
