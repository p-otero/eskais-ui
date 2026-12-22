import { data, defineResource, memoryService, recordSchema } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeAll, expect, test, vi } from "vitest"
import { z } from "zod"

import { lines, number, relation, text } from "@/components/ui/fields"
import { ResourceForm } from "@/components/ui/resource-form"
import { loadLazyModules } from "@/components/ui/use-lazy-module"

beforeAll(loadLazyModules)

const productFields = { id: data(z.number()), name: text({ label: "Name" }) }
const products = defineResource("relation-line-products", {
  one: "Product",
  other: "Products",
  title: (row) => row.name,
  fields: productFields,
  service: memoryService(recordSchema(productFields), {
    rows: [
      { id: 1, name: "Wing nut" },
      { id: 2, name: "Box" },
    ],
  }),
})

const orderFields = {
  id: data(z.number()),
  supplier: text({ label: "Supplier" }),
  lines: lines(
    {
      product: relation(() => products, { label: "Product", show: "name", input: "productId", required: true }),
      quantity: number({ label: "Quantity" }),
    },
    { label: "Lines" },
  ),
}
const service = memoryService(recordSchema(orderFields), {
  rows: [{ id: 7, supplier: "Green", lines: [{ product: { id: 2, name: "Box" }, quantity: 3 }] }],
})
const orders = defineResource("relation-line-orders", {
  one: "Order",
  other: "Orders",
  title: (row) => row.supplier,
  fields: orderFields,
  service,
})

test("an edit opens each line on its related record and sends its id", async () => {
  const user = userEvent.setup()
  const update = vi.spyOn(service, "update")
  render(
    <DataLayer user={null}>
      <ResourceForm resource={orders} id={7} draft={false} />
    </DataLayer>,
  )
  const box = await screen.findByRole<HTMLInputElement>("combobox", { name: "Product 1" })
  await waitFor(() => {
    expect(box.value).toBe("Box")
  })
  const quantity = screen.getByRole("textbox", { name: "Quantity 1" })
  await user.clear(quantity)
  await user.type(quantity, "5")
  await user.click(screen.getByRole("button", { name: /save/i }))
  await waitFor(() => {
    expect(update).toHaveBeenCalled()
  })
  expect(update.mock.calls[0]?.[1]).toEqual({ lines: [{ productId: 2, quantity: 5 }] })
})
