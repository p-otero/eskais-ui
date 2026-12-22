import {
  defineAction,
  defineApp,
  defineWords,
  format,
  formatted,
  memoryRouter,
  MoneyUnits,
  type CallContext,
} from "@eskais/app-sdk"
import { DataLayer, useFormat } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, expect, test } from "vitest"

import { money } from "@/components/ui/fields"
import { ActionForm } from "@/components/ui/resource-action-form"
import { ToastStack } from "@/components/ui/toast"

afterEach(cleanup)

const app = defineApp({ money: { currency: "EUR", units: MoneyUnits.minor } })
const words = defineWords("refund-amounts", { refunded: "{amount} refunded" })

function Total() {
  const fmt = useFormat()
  const order: { currency?: string } = {}
  return (
    <ul aria-label="Amounts">
      <li>{fmt.currency(1234)}</li>
      <li>{fmt.currency(1234, order.currency)}</li>
      <li>{fmt.currency(1234, null)}</li>
      <li>{fmt.currency(1234, "")}</li>
      <li>{fmt.currency(1234, "USD")}</li>
    </ul>
  )
}

function refundForm() {
  const sent: number[] = []
  const refund = defineAction({
    id: "amounts.refund",
    label: "Refund",
    input: { amount: money({ label: "Amount", required: true, min: 1 }) },
    run: ({ amount }: { amount: number }, _context: CallContext) => {
      sent.push(amount)
      return Promise.resolve({ amount })
    },
    success: ({ amount }) => words.refunded({ amount: formatted((locale) => format(locale).currency(amount)) }),
  })
  render(
    <DataLayer app={app} client={new QueryClient()} router={memoryRouter("/")} locale="en">
      <ActionForm action={refund} />
      <Total />
      <ToastStack labels={{ close: "Close" }} />
    </DataLayer>,
  )
  return sent
}

test("a refund of 0 is pointed out, never turned into a cent, and one of 12.34 says 12.34", async () => {
  const sent = refundForm()
  const user = userEvent.setup({ delay: null, pointerEventsCheck: 0 })
  const amount = await screen.findByRole<HTMLInputElement>("textbox", { name: /^Amount/u })
  await user.type(amount, "0")
  await user.click(screen.getByRole("button", { name: "Refund" }))
  await waitFor(() => expect(amount.getAttribute("aria-invalid")).toBe("true"))
  expect(amount.value).toBe("0")
  expect(sent).toEqual([])
  await user.clear(amount)
  await user.type(amount, "12.34")
  await user.click(screen.getByRole("button", { name: "Refund" }))
  expect(await screen.findByText("€12.34 refunded")).toBeTruthy()
  expect(sent).toEqual([1234])
})

test("useFormat reads the app's currency and units, and never lends them to a record that says none", () => {
  refundForm()
  const unknown = "1,234 in minor units, unknown currency"
  const amounts = within(screen.getByRole("list", { name: "Amounts" })).getAllByRole("listitem")
  expect(amounts.map((amount) => amount.textContent)).toEqual(["€12.34", unknown, unknown, unknown, "$12.34"])
})
