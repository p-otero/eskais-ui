import { defineResource, embeds, memoryService, quantityTimes } from "@eskais/app-sdk"
import { z } from "zod"

import { ResourceForm } from "@/components/ui/resource-form"

import { Backoffice } from "./app-sdk-backoffice"

const product = z.object({ id: z.number(), name: z.string().meta({ title: "Name" }) })

const products = defineResource<z.infer<typeof product>>()({
  key: "docs-line-products",
  label: { one: "Product", other: "Products" },
  schema: product,
  service: memoryService(product, {
    rows: [
      { id: 1, name: "Wing nut M6" },
      { id: 2, name: "Cardboard box S" },
      { id: 3, name: "Packing tape" },
    ],
  }),
  title: (row) => row.name,
})

const line = z.object({
  productId: z.number().meta({ title: "Product" }),
  quantity: z.number().int().min(1).meta({ title: "Quantity" }),
  unitCost: z.number().min(0).meta({ title: "Unit cost" }),
})

const purchaseOrder = z.object({
  id: z.number(),
  supplier: z.string().min(1).meta({ title: "Supplier" }),
  lines: z.array(line).min(1).meta({ title: "Lines" }),
})

const purchaseOrders = defineResource<z.infer<typeof purchaseOrder>>()({
  key: "docs-purchase-orders",
  label: { one: "Purchase order", other: "Purchase orders" },
  schema: purchaseOrder,
  service: memoryService(purchaseOrder, { rows: [] }),
  relations: { lines: embeds(z.array(line)) },
  fields: [
    { key: "supplier" },
    {
      key: "lines",
      fields: [{ key: "productId", resource: () => products }],
      total: { amount: quantityTimes("unitCost"), currency: "EUR" },
    },
  ],
})

const defaults = {
  supplier: "Greenhill Wholesale",
  lines: [
    { productId: 1, quantity: 300, unitCost: 0.18 },
    { productId: 2, quantity: 50, unitCost: 0.3 },
  ],
}

export default function ResourceLinesDemo() {
  return (
    <Backoffice>
      {() => <ResourceForm resource={purchaseOrders} defaults={defaults} draft={false} className="w-full max-w-2xl" />}
    </Backoffice>
  )
}
