import { defineAction, defineApp, defineValues, MoneyUnits, TextFormat } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { afterEach, expect, test } from "vitest"

import { choice, money, text } from "@/components/ui/fields"
import { ActionForm, ActionFormDialog } from "@/components/ui/resource-action-form"
import { ToastStack } from "@/components/ui/toast"

afterEach(cleanup)

const app = defineApp({ money: { currency: "EUR", units: MoneyUnits.minor } })

type Order = { id: number; total: number; refunded: number }
const order: Order = { id: 1, total: 5000, refunded: 1000 }

const reasons = defineValues({ damaged: "Damaged", late: "Late", other: "Other" })

function refundInto(sent: unknown[]) {
  return defineAction<Order>()({
    id: "orders.refund",
    label: "Refund",
    input: {
      amount: money({ label: "Amount", required: true, min: 1 }),
      reason: choice(reasons, { label: "Reason", required: true }),
      note: text({ label: "Note" }),
    },
    defaults: (row) => ({ amount: row.total - row.refunded, reason: reasons.values.late }),
    check: ({ amount }, { row }) =>
      amount > row.total - row.refunded ? { amount: "More than what is left to refund." } : undefined,
    hidden: { note: (values) => values.reason !== reasons.values.other },
    run: (row, input) => {
      sent.push({ id: row.id, ...input })
      return Promise.resolve()
    },
  })
}

function Layer({ children }: { children: ReactNode }) {
  return (
    <DataLayer app={app} client={new QueryClient()}>
      {children}
      <ToastStack />
    </DataLayer>
  )
}

test("an action's form draws each field's control, opens with its defaults and sends amounts in the app's units", async () => {
  const sent: unknown[] = []
  render(
    <Layer>
      <ActionForm action={refundInto(sent)} on={order} />
    </Layer>,
  )
  const amount = await screen.findByLabelText<HTMLInputElement>(/^Amount/u)
  expect(amount.value).toMatch(/^40([.,]00)?$/u)
  expect(screen.getByLabelText(/^Reason/u).textContent).toContain("Late")
  expect(screen.queryByLabelText("Note")).toBeNull()

  await userEvent.clear(amount)
  await userEvent.type(amount, "12.5")
  await userEvent.click(screen.getByRole("button", { name: "Refund" }))
  await waitFor(() => {
    expect(sent).toEqual([{ id: 1, amount: 1250, reason: "late" }])
  })
})

test("the check's answer shows beside its field and nothing is sent, in the form and in its dialog", async () => {
  const sent: unknown[] = []
  render(
    <Layer>
      <ActionFormDialog action={refundInto(sent)} on={order} trigger="Refund it" />
    </Layer>,
  )
  await userEvent.click(screen.getByRole("button", { name: "Refund it" }))
  const dialog = within(await screen.findByRole("dialog"))
  const amount = await dialog.findByLabelText(/^Amount/u)
  await userEvent.clear(amount)
  await userEvent.type(amount, "90")
  await userEvent.click(dialog.getByRole("button", { name: "Refund" }))
  await dialog.findByText("More than what is left to refund.")
  expect(amount.getAttribute("aria-invalid")).toBe("true")
  expect(sent).toEqual([])
})

test("a field its values bring in is drawn, and one only in the form is checked and never sent", async () => {
  const sent: unknown[] = []
  const invite = defineAction({
    id: "team.invite",
    label: "Invite",
    input: {
      password: text({ label: "Password", format: TextFormat.password, required: true }),
      repeat: text({ label: "Repeat it", format: TextFormat.password, transient: true }),
    },
    check: ({ password, repeat }) => (password === repeat ? undefined : { repeat: "The passwords differ." }),
    run: (input) => {
      sent.push(input)
      return Promise.resolve()
    },
  })
  render(
    <Layer>
      <ActionForm action={refundInto(sent)} on={order} defaults={{ reason: reasons.values.other }} />
      <ActionForm action={invite} />
    </Layer>,
  )
  await screen.findByLabelText("Note")
  await userEvent.type(await screen.findByLabelText(/^Password/u), "secret")
  await userEvent.type(screen.getByLabelText(/^Repeat it/u), "secre")
  await userEvent.click(screen.getByRole("button", { name: "Invite" }))
  await screen.findByText("The passwords differ.")
  expect(sent).toEqual([])
  await userEvent.type(screen.getByLabelText(/^Repeat it/u), "t")
  await userEvent.click(screen.getByRole("button", { name: "Invite" }))
  await waitFor(() => {
    expect(sent).toEqual([{ password: "secret" }])
  })
})
