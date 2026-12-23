import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import { afterEach, describe, expect, test } from "vitest"

import { ActionForm } from "@/components/ui/resource-action-form"
import { ResourceAuditLog } from "@/components/ui/resource-audit-log"
import { ResourceForm } from "@/components/ui/resource-form"
import { ResourceHistory } from "@/components/ui/resource-history"
import { ResourceRecord } from "@/components/ui/resource-record"
import { ResourceTable } from "@/components/ui/resource-table"

import { clerk, PaymentLayer, paymentShop } from "./fixtures/payments"

afterEach(cleanup)

const agent = createAgent()
const user = () => userEvent.setup({ delay: null, pointerEventsCheck: 0 })
const unknown = "1,234 in minor units, unknown currency"
const refusal = "Its currency isn't known: "

// Spec: the app's currency is the euro, which no payment here is in.
const noEuros = () => expect(document.body.textContent).not.toMatch(/€|EUR|12\.34/u)

describe("an amount whose currency is a related record's", () => {
  test("a table reads the record, and says so where it can't", async () => {
    const { payments } = paymentShop()
    render(
      <PaymentLayer>
        <ResourceTable resource={payments} rowActions={false} />
      </PaymentLayer>,
    )
    expect(await screen.findByText("¥1,234")).toBeTruthy()
    expect(await screen.findByText(unknown)).toBeTruthy()
    noEuros()
  })

  test("a record says so", async () => {
    const { payments, rowOf } = paymentShop()
    render(
      <PaymentLayer>
        <ResourceRecord resource={payments} row={rowOf(2)} />
      </PaymentLayer>,
    )
    expect(await screen.findByText(unknown)).toBeTruthy()
    noEuros()
  })

  test.each([
    [1, ["¥900", "¥1,234"]],
    [2, ["900 in minor units, unknown currency", unknown]],
  ])("the history of payment %i, whose versions don't carry the record", async (id, sides) => {
    const { payments, rowOf } = paymentShop()
    render(
      <PaymentLayer>
        <ResourceHistory resource={payments} id={id} row={rowOf(id)} />
      </PaymentLayer>,
    )
    const [entry] = await screen.findAllByRole("button", { name: /Ana/u })
    await user().click(entry!)
    const table = await screen.findByRole("table")
    for (const name of sides) expect(await within(table).findByRole("cell", { name })).toBeTruthy()
    noEuros()
  })

  test("the audit log, for a write that names one record or the other", async () => {
    const { payments, audit } = paymentShop()
    const context = { signal: new AbortController().signal, session: clerk }
    const write = (input: unknown) =>
      audit.record({ operation: "create", outcome: "done", resource: payments.key, input, session: clerk }, context)
    await write({ invoice_id: 1, amount: 1234 })
    await write({ invoice_id: 9, amount: 1234 })
    render(
      <PaymentLayer audit={audit}>
        <ResourceAuditLog />
      </PaymentLayer>,
    )
    expect(await screen.findByText(/amount: 1234(?! in)/u)).toBeTruthy()
    expect(await screen.findByText(/amount: 1,?234 in minor units, unknown currency/u)).toBeTruthy()
    noEuros()
  })

  test("a form keeps the amount as it is, and refuses another one", async () => {
    const { payments, rowOf, service } = paymentShop()
    render(
      <PaymentLayer>
        <ResourceForm resource={payments} id={2} draft={false} />
      </PaymentLayer>,
    )
    const amount = await screen.findByRole("textbox", { name: /^Amount/u })
    const person = user()
    await person.clear(amount)
    await person.type(amount, "20")
    await person.click(screen.getByRole("button", { name: "Save changes" }))
    expect(await screen.findByText(new RegExp(refusal, "u"))).toBeTruthy()
    expect(service.rows()[1]?.amount).toBe(1234)
    await person.clear(amount)
    await person.type(amount, "12.34")
    const number = screen.getByRole("textbox", { name: /^Number/u })
    await person.clear(number)
    await person.type(number, "P-20")
    await person.click(screen.getByRole("button", { name: "Save changes" }))
    await waitFor(() => expect(rowOf(2)).toMatchObject({ number: "P-20", amount: 1234 }))
  })

  test("an action's form names what it lacks, and sends nothing", async () => {
    const { refund, refunds, rowOf } = paymentShop()
    render(
      <PaymentLayer>
        <ActionForm action={refund} on={rowOf(2)} />
      </PaymentLayer>,
    )
    fireEvent.input(await screen.findByRole("textbox", { name: /^Amount/u }), { target: { value: "5" } })
    fireEvent.click(screen.getByRole("button", { name: "Refund" }))
    expect(await screen.findByText(new RegExp(refusal, "u"))).toBeTruthy()
    expect(refunds).toEqual([])
    expect(agent.snapshot().some((item) => item.label === "Refund")).toBe(true)
  })
})
