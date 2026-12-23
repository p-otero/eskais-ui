import {
  Align,
  defineResource,
  HttpMethod,
  LinesLayout,
  MobileSlot,
  msg,
  quantityTimes,
  restService,
  SortDirection,
} from "@eskais/app-sdk"
import { ClipboardListIcon } from "lucide-react"

import { choice, date, datetime, lines, money, number, relation, text } from "@/components/ui/fields"

import { writersOnly, writing } from "./permissions"
import { products } from "./resources"
import { purchaseOrderStatus } from "./schemas"

// Spec: an order is created with its lines in one body, `{ supplier, lines: [{ productId, quantity, unitCost }] }`,
// and comes back with each line's product, `{ id, name }`.
export const purchaseOrders = defineResource("purchase-orders", {
  one: "Purchase order",
  other: "Purchase orders",
  icon: ClipboardListIcon,
  service: restService("/api/purchase-orders", { updateMethod: HttpMethod.put }),
  title: (row) => row.number,
  description: (row) => row.supplier,
  fields: {
    id: number(),
    number: text({ label: "Number", readOnly: true, sortable: true, column: { mobile: MobileSlot.title } }),
    supplier: text({
      label: "Supplier",
      required: true,
      maxLength: 80,
      column: { mobile: MobileSlot.description },
    }),
    status: choice(purchaseOrderStatus, { label: "Status", readOnly: true }),
    expectedDate: date({ label: "Expected", nullable: true }),
    total: money({ label: "Total", readOnly: true, column: { align: Align.end, mobile: MobileSlot.meta } }),
    lines: lines(
      {
        product: relation(() => products, {
          label: "Product",
          required: true,
          show: "name",
          input: "productId",
        }),
        quantity: number({ label: "Quantity", required: true, integer: true, min: 1 }),
        unitCost: money({ label: "Unit cost", required: true, min: 0 }),
      },
      {
        label: "Lines",
        required: true,
        column: false,
        total: { amount: quantityTimes("unitCost") },
        layout: LinesLayout.groups,
      },
    ),
    createdAt: datetime({ label: "Created", readOnly: true, column: false }),
  },
  can: {
    ...writersOnly,
    update: ({ has, row }) =>
      writing(
        has,
        row === undefined ||
          row.status === purchaseOrderStatus.values.draft || {
            allowed: false,
            reason: msg("purchaseOrders.onlyDrafts"),
          },
      ),
  },
  defaultSort: [{ field: "number", direction: SortDirection.desc }],
})
