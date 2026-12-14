import { ApprovalStatus, defineView, memoryRouter, type Approval, type ApprovalSource } from "@eskais/app-sdk"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, test } from "vitest"

import { ActionForm } from "@/components/ui/resource-action-form"
import { ActionPreviewPanel } from "@/components/ui/resource-action-preview"
import { ResourceApprovals } from "@/components/ui/resource-approvals"
import { ResourceAuditLog } from "@/components/ui/resource-audit-log"
import { ResourceDashboard } from "@/components/ui/resource-dashboard"
import { ResourceDetail } from "@/components/ui/resource-detail"
import { ResourceFilters } from "@/components/ui/resource-filters"
import { ResourceForm } from "@/components/ui/resource-form"
import { ResourceHistory } from "@/components/ui/resource-history"
import { ResourcePage } from "@/components/ui/resource-page"
import { ResourceRecord } from "@/components/ui/resource-record"
import { ResourceTable } from "@/components/ui/resource-table"

import { AmountLayer, amountShop, clerk } from "./fixtures/amounts"

afterEach(cleanup)

const user = () => userEvent.setup({ delay: null, pointerEventsCheck: 0 })
const box = (name: string | RegExp) => screen.getByRole<HTMLInputElement>("textbox", { name })
const plain = (element: Element | null | undefined) => (element?.textContent ?? "").replaceAll(" ", " ")

async function retype(name: string | RegExp, text: string) {
  const person = user()
  await person.clear(box(name))
  await person.type(box(name), text)
}

const save = () => user().click(screen.getByRole("button", { name: "Save" }))

describe("a form over amounts in minor units", () => {
  test("shows 12.34 for 1234 and stores what a person types, to the cent", async () => {
    const { orders, rowOf } = amountShop()
    render(
      <AmountLayer>
        <ResourceForm resource={orders} id={1} draft={false} />
      </AmountLayer>,
    )
    await screen.findByRole("textbox", { name: /^Total/u })
    expect(box(/^Total/u).value).toBe("12.34")
    await retype(/^Total/u, "8.2")
    await save()
    await waitFor(() => expect(rowOf(1)?.total).toBe(820))
  })

  test("refuses more decimals than the currency has, on its field, and saves nothing", async () => {
    const { orders, rowOf } = amountShop()
    render(
      <AmountLayer>
        <ResourceForm resource={orders} id={1} draft={false} />
      </AmountLayer>,
    )
    await screen.findByRole("textbox", { name: /^Total/u })
    await retype(/^Total/u, "1.005")
    await save()
    expect(await screen.findByText("Use at most 2 decimals.")).toBeTruthy()
    expect(box(/^Total/u).value).toBe("1.005")
    expect(box(/^Total/u).getAttribute("aria-invalid")).toBe("true")
    expect(rowOf(1)?.total).toBe(1234)
  })

  test("keeps the amount typed when the currency changes, and stores it in the new one's units", async () => {
    const { orders, rowOf } = amountShop()
    render(
      <AmountLayer>
        <ResourceForm resource={orders} id={1} draft={false} />
      </AmountLayer>,
    )
    await screen.findByRole("textbox", { name: /^Total/u })
    await user().click(screen.getByRole("radio", { name: "BHD" }))
    expect(box(/^Total/u).value).toBe("12.34")
    await save()
    await waitFor(() => expect(rowOf(1)).toMatchObject({ currency: "BHD", total: 12_340, lines: [{ price: 2500 }] }))
  })

  test("a currency without decimals takes none", async () => {
    const { orders, rowOf } = amountShop()
    render(
      <AmountLayer>
        <ResourceForm resource={orders} id={2} draft={false} />
      </AmountLayer>,
    )
    await screen.findByRole("textbox", { name: /^Total/u })
    expect(box(/^Total/u).value).toBe("1,500")
    await retype(/^Total/u, "1600")
    await save()
    await waitFor(() => expect(rowOf(2)?.total).toBe(1600))
  })

  test("its lines and their total read the record's currency", async () => {
    const { orders, rowOf } = amountShop()
    render(
      <AmountLayer>
        <ResourceForm resource={orders} id={1} draft={false} />
      </AmountLayer>,
    )
    const lines = await screen.findByRole("group", { name: /^Lines/u })
    expect(box(/^Price 1\b/u).value).toBe("2.5")
    expect(plain(lines)).toContain("€5.00")
    await retype(/^Price 1\b/u, "2.51")
    await waitFor(() => expect(plain(lines)).toContain("€5.02"))
    await save()
    await waitFor(() => expect(rowOf(1)?.lines).toMatchObject([{ price: 251 }]))
  })
})

describe("records with amounts in minor units", () => {
  test("a table prints each in its row's currency, with its decimals", async () => {
    const { orders } = amountShop()
    render(
      <AmountLayer>
        <ResourceTable resource={orders} actions={false} />
      </AmountLayer>,
    )
    const table = await screen.findByRole("table", { name: "Orders" })
    await within(table).findByText("A-1")
    expect(plain(table)).toContain("€12.34")
    expect(plain(table)).toContain("¥1,500")
    expect(plain(table)).toContain("BHD 1,005.005")
  })

  test("the record and its page print them too, its lines in the record's currency", async () => {
    const { orders, rowOf } = amountShop()
    const { unmount } = render(
      <AmountLayer>
        <ResourceRecord resource={orders} row={rowOf(2)!} />
      </AmountLayer>,
    )
    expect(screen.getByText("¥1,500")).toBeTruthy()
    unmount()
    render(
      <AmountLayer>
        <ResourceDetail resource={orders} id={2} />
      </AmountLayer>,
    )
    expect(plain(await screen.findByRole("table", { name: "Lines" }))).toContain("¥750")
    expect(screen.getByText("¥1,500")).toBeTruthy()
  })

  test("a cell edits in the unit it shows, and refuses a decimal too many", async () => {
    const person = user()
    const { orders, rowOf } = amountShop()
    render(
      <AmountLayer>
        <ResourceTable resource={orders} actions={false} />
      </AmountLayer>,
    )
    const cell = await screen.findByRole("group", { name: "Total, A-1" })
    const start = () =>
      within(cell)
        .getAllByRole("button")
        .find((button) => button.getAttribute("aria-describedby") !== null)!
    start().focus()
    await person.keyboard("{Enter}")
    const field = within(cell).getByRole<HTMLInputElement>("textbox")
    expect(field.value).toBe("12.34")
    await person.clear(field)
    await person.type(field, "20.005{Enter}")
    expect(await screen.findByText("Use at most 2 decimals.")).toBeTruthy()
    expect(rowOf(1)?.total).toBe(1234)
    await person.clear(within(cell).getByRole("textbox"))
    await person.type(within(cell).getByRole("textbox"), "20.5{Enter}")
    await waitFor(() => expect(rowOf(1)?.total).toBe(2050))
  })
})

function filters(path?: string) {
  const { orders } = amountShop()
  const view = defineView(orders)
  const router = memoryRouter(path ?? "/amount-orders")
  render(
    <AmountLayer router={router}>
      <ResourceFilters resource={orders} view={view} filterUi="chips" />
    </AmountLayer>,
  )
  return view
}

describe("a filter over amounts in minor units", () => {
  test("takes the amount a person types, keeps it stored, and its chip reads as money", async () => {
    const person = user()
    const view = filters()
    await person.click(await screen.findByRole("button", { name: /Total/u }))
    await person.type(await screen.findByRole("textbox", { name: "Minimum" }), "10.5")
    await person.tab()
    await person.type(screen.getByRole("textbox", { name: "Maximum" }), "20{Enter}")
    await waitFor(() => expect(view.getState().filter).toEqual({ total: { op: "between", min: 1050, max: 2000 } }))
    expect(await screen.findByText(/€10\.50–€20\.00/u)).toBeTruthy()
    expect(view.url(view.getState())).toContain("1050")
  })

  test("says so for a decimal too many, and filters nothing", async () => {
    const person = user()
    const view = filters()
    await person.click(await screen.findByRole("button", { name: /Total/u }))
    const minimum = await screen.findByRole<HTMLInputElement>("textbox", { name: "Minimum" })
    await person.type(minimum, "1.005")
    await person.tab()
    const field = minimum.closest<HTMLElement>('[data-slot="field"]')!
    expect(await within(field).findByText("Use at most 2 decimals.")).toBeTruthy()
    expect(minimum.value).toBe("1.005")
    expect(view.getState().filter).toEqual({})
  })
})

describe("figures over amounts in minor units", () => {
  test("a stat, its target and a chart's table read as money", async () => {
    const { dashboard } = amountShop()
    render(
      <AmountLayer>
        <ResourceDashboard dashboard={dashboard} />
      </AmountLayer>,
    )
    const figures = await screen.findByRole("list", { name: "Sales figures" })
    expect(await within(figures).findByText("€12.34")).toBeTruthy()
    expect(within(figures).getByText("Target €50.00")).toBeTruthy()
    const table = await screen.findByRole("table", { name: "By order" })
    expect(within(table).getByRole("cell", { name: "€12.34" })).toBeTruthy()
  })
})

describe("files with amounts in minor units", () => {
  test("an import reads and previews them as people write them, each row in its currency", async () => {
    const person = user()
    const { orders, importer, service } = amountShop()
    render(
      <AmountLayer>
        <ResourcePage resource={orders} importer={importer} />
      </AmountLayer>,
    )
    await person.click(await screen.findByRole("button", { name: "Import file" }))
    const dialog = await screen.findByRole("dialog", { name: "Import orders" })
    const csv = ["Number,Currency,Total", "B-1,EUR,0.29", "B-2,JPY,300", "B-3,BHD,1.005", "B-4,EUR,1.005"].join("\n")
    await person.upload(
      dialog.querySelector<HTMLInputElement>('input[type="file"]')!,
      new File([csv], "orders.csv", { type: "text/csv" }),
    )
    await person.click(await within(dialog).findByRole("button", { name: "Next" }))
    const table = await within(dialog).findByRole("table")
    expect(plain(table)).toContain("€0.29")
    expect(plain(table)).toContain("¥300")
    expect(plain(table)).toContain("BHD 1.005")
    expect(plain(table)).toContain("total: Use at most 2 decimals.")
    await person.click(within(dialog).getByRole("button", { name: "Import 3 rows" }))
    await waitFor(() =>
      expect(service.rows().flatMap((row) => (row.number.startsWith("B") ? [row.total] : []))).toEqual([29, 300, 1005]),
    )
  })
})

describe("changes of amounts in minor units", () => {
  test("a record's history words each side in the currency it had then", async () => {
    const person = user()
    const { orders, rowOf } = amountShop()
    render(
      <AmountLayer>
        <ResourceHistory resource={orders} id={1} row={rowOf(1)!} />
      </AmountLayer>,
    )
    const entries = await screen.findAllByRole("button", { name: /Ana/u })
    await person.click(entries[0]!)
    const table = await screen.findByRole("table")
    expect(within(table).getByRole("cell", { name: "¥1,200" })).toBeTruthy()
    expect(within(table).getByRole("cell", { name: "€12.34" })).toBeTruthy()
  })

  test("an action's preview and an approval's read in the record's currency", async () => {
    const { refund, rowOf, orders } = amountShop()
    const target = { kind: "row", row: rowOf(3)! } as const
    const { unmount } = render(
      <AmountLayer>
        <ActionPreviewPanel action={refund} target={target} input={{ total: 5 * 1000 }} />
      </AmountLayer>,
    )
    expect(plain((await screen.findByText(/1,005\.005/u)).closest("li"))).toContain("BHD 1,000.005")
    unmount()
    const approval: Approval = {
      id: "a1",
      key: "a1",
      ids: ["3"],
      target,
      action: refund.id,
      label: "Refund",
      status: ApprovalStatus.pending,
      requestedBy: [{ kind: "agent", id: "assistant", name: "Assistant" }],
      requestedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      resource: orders.key,
      preview: await refund.preview(target, { total: 5000 }),
    }
    const source: ApprovalSource = {
      id: "approvals",
      list: () => Promise.resolve([approval]),
      decide: () => Promise.resolve(approval),
      checkDecision: () => true,
    }
    render(
      <AmountLayer>
        <ResourceApprovals source={source} resources={[orders]} />
      </AmountLayer>,
    )
    expect(plain((await screen.findByText(/1,005\.005/u)).closest("li"))).toContain("BHD 1,000.005")
  })

  test("an edit conflict shows both versions as money", async () => {
    const { orders, service } = amountShop()
    render(
      <AmountLayer>
        <ResourceForm resource={orders} id={1} draft={false} />
      </AmountLayer>,
    )
    await screen.findByRole("textbox", { name: /^Total/u })
    await service.update(1, { total: 3000 }, { signal: new AbortController().signal })
    await retype(/^Total/u, "20.5")
    await save()
    const dialog = await screen.findByRole("dialog")
    expect(plain(dialog)).toContain("€20.50")
    expect(plain(dialog)).toContain("€30.00")
  })

  test("the audit log reads a write's amounts as people do", async () => {
    const { orders, audit } = amountShop()
    const context = { signal: new AbortController().signal, session: clerk }
    await audit.record(
      {
        operation: "create",
        outcome: "done",
        resource: orders.key,
        input: { currency: "BHD", total: 1005 },
        session: clerk,
      },
      context,
    )
    render(
      <AmountLayer audit={audit}>
        <ResourceAuditLog />
      </AmountLayer>,
    )
    expect(await screen.findByText(/total: 1\.005/u)).toBeTruthy()
  })
})

describe("an action's form over an amount in minor units", () => {
  test("takes 5.5 for 550, with the input schema's limits in the unit people type", async () => {
    const { refund, refunds, rowOf } = amountShop()
    render(
      <AmountLayer>
        <ActionForm action={refund} target={{ kind: "row", row: rowOf(1)! }} />
      </AmountLayer>,
    )
    fireEvent.input(await screen.findByRole("textbox", { name: /^Total/u }), { target: { value: "5.555" } })
    fireEvent.click(screen.getByRole("button", { name: "Refund" }))
    expect(await screen.findByText("Use at most 2 decimals.")).toBeTruthy()
    await retype(/^Total/u, "5.5")
    fireEvent.click(screen.getByRole("button", { name: "Refund" }))
    await waitFor(() => expect(refunds).toEqual([{ total: 550 }]))
  })
})
