import { defineResource, memoryService, quantityTimes } from "@eskais/app-sdk"

import { lines, money, number, relation, text } from "@/components/ui/fields"
import { ResourceForm } from "@/components/ui/resource-form"

import { Backoffice } from "./app-sdk-backoffice"

const productFields = { id: number(), name: text({ label: "Name" }) }

const wingNut = { id: 1, name: "Wing nut M6" }
const box = { id: 2, name: "Cardboard box S" }
const tape = { id: 3, name: "Packing tape" }

const products = defineResource("docs-line-products", {
  one: "Product",
  other: "Products",
  service: memoryService({ rows: [wingNut, box, tape] }),
  title: (row) => row.name,
  fields: productFields,
})

const fields = {
  id: number(),
  supplier: text({ label: "Supplier", required: true }),
  lines: lines(
    {
      product: relation(() => products, { label: "Product", show: "name", input: "productId", required: true }),
      quantity: number({ label: "Quantity", required: true, integer: true, min: 1 }),
      unitCost: money({ label: "Unit cost", required: true, min: 0 }),
    },
    { label: "Lines", required: true, column: false, total: { amount: quantityTimes("unitCost") } },
  ),
}

const purchaseOrders = defineResource("docs-purchase-orders", {
  one: "Purchase order",
  other: "Purchase orders",
  service: memoryService({ rows: [] }),
  title: (row) => row.supplier,
  fields,
})

const defaults = {
  supplier: "Greenhill Wholesale",
  lines: [
    { productId: wingNut.id, quantity: 300, unitCost: 0.18 },
    { productId: box.id, quantity: 50, unitCost: 0.3 },
  ],
}

export default function ResourceLinesDemo() {
  return (
    <Backoffice>
      {() => <ResourceForm resource={purchaseOrders} defaults={defaults} draft={false} className="w-full max-w-2xl" />}
    </Backoffice>
  )
}
