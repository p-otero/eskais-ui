import {
  belongsTo,
  createSession,
  defineResource,
  memoryRouter,
  memoryService,
  ResourceAction,
  type ColumnDef,
  type Session,
} from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import { afterEach, describe, expect, test, vi } from "vitest"
import { z } from "zod"

import { ResourceTable } from "@/components/ui/resource-table"
import { ToastStack } from "@/components/ui/toast"

afterEach(cleanup)

const agent = createAgent()

const person = z.object({ id: z.number(), name: z.string() })
const Status = { draft: "draft", sent: "sent", paid: "paid" } as const
const invoice = z.object({
  id: z.number(),
  number: z.string(),
  status: z.enum(Status),
  due: z.iso.date().nullable().optional(),
  priority: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  ownerId: z.number(),
})
type Invoice = z.infer<typeof invoice>

const columns: ColumnDef<Invoice>[] = [
  { key: "number" },
  { key: "status", editable: true },
  { key: "due", editable: true },
  { key: "owner", editable: true },
]

function office(update?: () => Promise<Invoice>) {
  const people = defineResource<z.infer<typeof person>>()({
    key: "people",
    label: { one: "Person", other: "People" },
    schema: person,
    service: memoryService(person, {
      rows: [
        { id: 1, name: "Ada" },
        { id: 2, name: "Grace" },
      ],
    }),
    title: (row) => row.name,
  })
  const service = memoryService(invoice, {
    rows: [{ id: 7, number: "F-7", status: Status.draft, due: "2026-11-10", priority: 1, ownerId: 1 }],
  })
  if (update) vi.spyOn(service, "update").mockImplementation(update)
  const invoices = defineResource<Invoice>()({
    key: "cell-invoices",
    label: { one: "Invoice", other: "Invoices" },
    schema: invoice,
    service,
    title: (row) => row.number,
    relations: { owner: belongsTo(() => people, { key: "ownerId" }) },
    fields: [
      {
        key: "status",
        valueLabels: { draft: "Draft", sent: "Sent", paid: "Paid" },
      },
      { key: "due" },
      { key: "owner" },
    ],
  })
  return { invoices, service }
}

async function setup(options: { session?: Session; update?: () => Promise<Invoice> } = {}) {
  const { invoices, service } = office(options.update)
  render(
    <DataLayer
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      router={memoryRouter("/")}
      session={options.session ?? createSession({ user: { id: 1 } })}
      locale="en"
    >
      <ResourceTable resource={invoices} columns={columns} actions={false} />
      <ToastStack labels={{ close: "Close" }} />
    </DataLayer>,
  )
  const stored = () => service.get(7, { signal: new AbortController().signal })
  await screen.findByText("F-7")
  await screen.findByRole("button", { name: "Person, F-7 Ada" })
  return { stored, user: userEvent.setup() }
}

const cell = (name: string) => screen.findByRole("button", { name })

async function editCell(column: string, value: unknown) {
  const list = agent.snapshot().find((item) => item.label === "Invoices list")
  if (!list) throw new Error("No list tool on the page.")
  const result = await agent.act({ steps: [{ ref: list.ref, action: "editCell", args: ["7", column, value] }] })
  return result.ok ? undefined : result.error?.message
}

describe("ResourceTable cells that edit by choosing", () => {
  test("Enter opens the field's own list, a choice saves, and the focus comes back to the cell", async () => {
    const { stored, user } = await setup()
    const status = await cell("Status, F-7 Draft")
    status.focus()
    await user.keyboard("{Enter}")
    const list = await screen.findByRole("listbox")
    await user.click(within(list).getByRole("option", { name: "Sent" }))
    await waitFor(async () => expect((await stored()).status).toBe(Status.sent))
    await waitFor(() => expect(document.activeElement?.textContent).toBe("Sent"))
  })

  test("Escape leaves the value as it was and gives the focus back", async () => {
    const { stored, user } = await setup()
    const status = await cell("Status, F-7 Draft")
    status.focus()
    await user.keyboard("{F2}")
    await screen.findByRole("listbox")
    await user.keyboard("{Escape}")
    await waitFor(() => expect(document.activeElement?.textContent).toBe("Draft"))
    expect((await stored()).status).toBe(Status.draft)
  })

  test("a date opens its calendar", async () => {
    const { stored, user } = await setup()
    await user.click(await screen.findByRole("button", { name: /^due, F-7/u }))
    const calendar = await screen.findByRole("dialog")
    await user.click(within(calendar).getByRole("gridcell", { name: /November 20/u }))
    await waitFor(async () => expect((await stored()).due).toBe("2026-11-20"))
  })

  test("a related record opens its search, and the cell never shows the old record or an id", async () => {
    const { stored, user } = await setup()
    await user.click(await cell("Person, F-7 Ada"))
    const seen: string[] = []
    const table = screen.getByRole("table")
    const watch = new MutationObserver(() => {
      seen.push(table.querySelectorAll("[data-slot=resource-cell-choice]")[2]?.textContent ?? "")
    })
    const grace = await screen.findByRole("option", { name: "Grace" })
    watch.observe(table, { childList: true, subtree: true, characterData: true })
    await user.click(grace)
    expect(await cell("Person, F-7 Grace")).toBeTruthy()
    await waitFor(async () => expect((await stored()).ownerId).toBe(2))
    await waitFor(() => expect(seen.length).toBeGreaterThan(0))
    watch.disconnect()
    expect(seen.filter((text) => !text.startsWith("Grace"))).toEqual([])
  })

  test("a refused save puts the record back, with why", async () => {
    const { promise, reject } = Promise.withResolvers<Invoice>()
    const { user } = await setup({ update: () => promise })
    await user.click(await cell("Person, F-7 Ada"))
    await user.click(await screen.findByRole("option", { name: "Grace" }))
    expect(await cell("Person, F-7 Grace")).toBeTruthy()
    reject(new Error("boom"))
    expect(await cell("Person, F-7 Ada")).toBeTruthy()
    expect(await screen.findByText(/went wrong/u)).toBeTruthy()
  })

  test("a session that can't update gets the cell off, described by the reason", async () => {
    const { user } = await setup({
      session: createSession({
        user: { id: 1 },
        can: (action) => action !== ResourceAction.update || { allowed: false, reason: "Audit week" },
      }),
    })
    const status = await cell("Status, F-7 Draft")
    expect(status.getAttribute("aria-disabled")).toBe("true")
    expect(document.getElementById(status.getAttribute("aria-describedby")!)?.textContent).toContain("Audit week")
    await user.click(status)
    expect(screen.queryByRole("listbox")).toBeNull()
    expect(await editCell("status", "sent")).toContain("Audit week")
  })

  test("agents choose by value, label or id, and a value the field doesn't take is refused", async () => {
    const { stored } = await setup()
    expect(await editCell("status", "Paid")).toBeUndefined()
    expect(await editCell("owner", 2)).toBeUndefined()
    expect(await editCell("due", "2026-12-01")).toBeUndefined()
    await waitFor(async () =>
      expect(await stored()).toMatchObject({ status: Status.paid, ownerId: 2, due: "2026-12-01" }),
    )
    expect(await editCell("status", "lost")).toContain("editCell isn't valid")
    expect(await editCell("number", "F-8")).toContain('no editable column named "number"')
    expect((await stored()).status).toBe(Status.paid)
  })
})
