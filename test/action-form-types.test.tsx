import { defineAction } from "@eskais/app-sdk"
import { expect, expectTypeOf, test } from "vitest"
import { z } from "zod"

import { ActionForm, ActionFormDialog } from "@/components/ui/resource-action-form"
import { ResourceActionButton } from "@/components/ui/resource-actions"
import { number } from "@/components/ui/fields"

const order = z.object({ id: z.number(), total: z.number() })
type Order = z.infer<typeof order>
type Customer = { id: number; name: string }

const discount = defineAction(order, {
  id: "orders.discount",
  input: {
    percent: number({ required: true }),
  },
  run: (row) => Promise.resolve(row),
})

test("ActionForm takes the action's own rows, input and result", () => {
  const paid: Order = { id: 1, total: 5 }
  const customer: Customer = { id: 1, name: "Ana" }
  const typed = () => [
    <ActionForm
      key="typed"
      action={discount}
      on={paid}
      defaults={{ percent: 5, percentAgain: 5 }}
      onSuccess={({ result }) => {
        expectTypeOf(result).toEqualTypeOf<Order>()
      }}
    />,
    <ActionForm key="empty" action={discount} defaults={{ percent: null }} />,
    // @ts-expect-error a customer isn't an order
    <ActionForm key="row" action={discount} on={customer} />,
    // @ts-expect-error the percent is a number
    <ActionForm key="input" action={discount} defaults={{ percent: "5" }} />,
    <ResourceActionButton
      key="button"
      action={discount}
      on={paid}
      onSuccess={({ result }) => {
        expectTypeOf(result).toEqualTypeOf<Order>()
      }}
    />,
    // @ts-expect-error the button runs on the action's rows too
    <ResourceActionButton key="customer" action={discount} on={customer} />,
    // @ts-expect-error and opens its form with its input
    <ResourceActionButton key="defaults" action={discount} defaults={{ percent: "5" }} />,
    <ActionFormDialog
      key="dialog"
      action={discount}
      announce={(result) => {
        expectTypeOf(result).toEqualTypeOf<Order>()
      }}
    />,
  ]
  expect(typed).toBeTypeOf("function")
})
