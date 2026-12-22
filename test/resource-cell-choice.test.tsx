import {
  defineResource,
  defineValues,
  memoryRouter,
  memoryService,
  type ColumnDef,
  type ResourceCan,
} from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import { afterEach, describe, expect, test, vi } from "vitest"
import { z } from "zod"

import { data, text as textField, choice, date, relation } from "@/components/ui/fields"
import { ResourceTable } from "@/components/ui/resource-table"
import { ToastStack } from "@/components/ui/toast"

import { hoverPastDelay } from "./hover-tooltip"

afterEach(cleanup)

const agent = createAgent()

const person = z.object({ id: z.number(), name: z.string() })
const Status = { draft: "draft", sent: "sent", paid: "paid" } as const
const invoice = z.object({
  id: z.number(),
  number: z.string(),
  status: z.enum(Status),
  due: z.iso.date().nullable().optional(),
  ownerId: z.number(),
})
type Invoice = z.infer<typeof invoice>

const columns: ColumnDef<Invoice>[] = [
  { key: "number" },
  { key: "status", editable: true },
  { key: "due", editable: true },
  { key: "ownerId", editable: true },
]

function office(update?: () => Promise<Invoice>, can?: ResourceCan<Invoice>) {
  const people = defineResource("people", {
    one: "Person",
    other: "People",
    service: memoryService(person, {
      rows: [
        { id: 1, name: "Ada" },
        { id: 2, name: "Grace" },
      ],
    }),
    title: (row) => row.name,
    fields: {
      id: data(z.number()),
      name: textField(),
    },
  })
  const service = memoryService(invoice, {
    rows: [{ id: 7, number: "F-7", status: Status.draft, due: "2026-11-10", ownerId: 1 }],
  })
  if (update) vi.spyOn(service, "update").mockImplementation(update)
  const invoices = defineResource("cell-invoices", {
    one: "Invoice",
    other: "Invoices",
    service,
    title: (row) => row.number,
    fields: {
      id: data(z.number()),
      number: textField({ readOnly: true }),
      status: choice(defineValues({ draft: "Draft", sent: "Sent", paid: "Paid" }), { required: true }),
      due: date({ nullable: true }),
      ownerId: relation(() => people, { label: "Person", required: true, show: "name", load: true }),
    },
    ...(can === undefined ? {} : { can }),
  })
  return { invoices, service }
}

async function setup(options: { can?: ResourceCan<Invoice>; update?: () => Promise<Invoice> } = {}) {
  const { invoices, service } = office(options.update, options.can)
  render(
    <DataLayer
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      router={memoryRouter("/")}
      user={{ id: 1 }}
      locale="en"
    >
      <ResourceTable resource={invoices} columns={columns} rowActions={false} />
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
    await user.click(await screen.findByRole("button", { name: /^Due, F-7/u }))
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

  test("a cell the session can't update says why in its hint and its tooltip, and F2 or Enter opens nothing", async () => {
    await setup({
      can: { update: { allowed: false, reason: "Invoices are locked." } },
    })
    const status = await cell("Status, F-7 Draft")
    expect(status.getAttribute("aria-disabled")).toBe("true")
    expect(document.getElementById(status.getAttribute("aria-describedby") ?? "")?.textContent).toBe(
      "Invoices are locked.",
    )
    expect(status.hasAttribute("title")).toBe(false)
    const user = userEvent.setup()
    await hoverPastDelay(user, status)
    expect((await screen.findByRole("tooltip")).textContent).toBe("Invoices are locked.")
    status.focus()
    await user.keyboard("{F2}")
    await user.keyboard("{Enter}")
    expect(screen.queryByRole("listbox")).toBeNull()
  })

  test("a cell reads as text, not a button: no hit area past its row, press shift or glass, and a taller row on touch", async () => {
    await setup()
    const classes = (await cell("Status, F-7 Draft")).className.split(/\s+/u)
    for (const button of [
      "touch-target",
      "select-none",
      "active:not-data-disabled:translate-y-px",
      "hover:glass-control",
    ])
      expect(classes).not.toContain(button)
    expect(classes).toContain("pointer-coarse:min-h-(--control-height-touch)")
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
      can: { update: { allowed: false, reason: "Audit week" } },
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
    expect(await editCell("ownerId", 2)).toBeUndefined()
    expect(await editCell("due", "2026-12-01")).toBeUndefined()
    await waitFor(async () =>
      expect(await stored()).toMatchObject({ status: Status.paid, ownerId: 2, due: "2026-12-01" }),
    )
    expect(await editCell("status", "lost")).toContain("editCell isn't valid")
    expect(await editCell("number", "F-8")).toContain('no editable column named "number"')
    expect((await stored()).status).toBe(Status.paid)
  })
})
