import {
  defineAction,
  defineBulkAction,
  defineResource,
  hasMany,
  MobileSlot,
  msg,
  SortDirection,
  TextFormat,
  type CallContext,
} from "@eskais/app-sdk"
import { UsersIcon } from "lucide-react"

import { choice, datetime, number, relation, text } from "@/components/ui/fields"
import { Tone } from "@/lib/tone"

import { countries } from "./countries"
import { NewCustomerScreen } from "./onboarding"
import { both, writes } from "./permissions"
import { customer, customerStatus, type Customer } from "./schemas"
import { customerService } from "./services"

export const customers = defineResource<Customer>()("customers", {
  one: "Customer",
  other: "Customers",
  schema: customer,
  service: customerService,
  title: (row) => row.name,
  fields: {
    id: number(),
    name: text({ label: "Name", required: true, maxLength: 120, sortable: true, column: { mobile: MobileSlot.title } }),
    email: text({
      label: "Email",
      required: true,
      format: TextFormat.email,
      column: { mobile: MobileSlot.description },
    }),
    countryId: relation(() => countries, {
      label: "Country",
      required: true,
      show: "name",
      load: true,
      filter: true,
      column: { mobile: MobileSlot.meta },
    }),
    taxId: text({ label: "Tax id", maxLength: 20, column: false }),
    status: choice(customerStatus, { label: "Status", required: true, filter: true }),
    createdAt: datetime({ label: "Joined", readOnly: true, relative: true, sortable: true }),
  },
  related: { orders: hasMany("orders", { foreignKey: "customerId" }) },
  can: {
    create: writes,
    update: writes,
    import: writes,
    remove: (context) =>
      both(writes(context), () =>
        context.row?.status === customerStatus.values.active
          ? { allowed: false, reason: msg("demo.customers.blockFirst") }
          : true,
      ),
  },
  defaultSort: [{ field: "name", direction: SortDirection.asc }],
  icon: UsersIcon,
  description: (row) => row.email,
  routes: { create: NewCustomerScreen },
  audit: { createdAt: "createdAt", updatedAt: "updatedAt" },
  actions: () => [issueInvoice, blockCustomer],
})

const setStatus = (status: Customer["status"]) => async (rows: readonly Customer[], context: CallContext) => {
  await Promise.all(rows.map((row) => customerService.update(row.id, { status }, context)))
}

export const blockCustomer = defineBulkAction(customers, {
  id: "customers.block",
  label: "Block",
  confirm: {
    tone: Tone.destructive,
    title: msg("demo.customers.blockTitle"),
    description: msg("demo.customers.blockDescription"),
  },
  can: (context) =>
    both(writes(context), () =>
      context.row?.status === customerStatus.values.blocked
        ? { allowed: false, reason: msg("demo.customers.alreadyBlocked") }
        : true,
    ),
  batch: (rows, _input, context) => setStatus(customerStatus.values.blocked)(rows, context),
  optimistic: (row) => ({ ...row, status: customerStatus.values.blocked }),
  undo: (rows, _result, context) => setStatus(customerStatus.values.active)(rows, context),
  success: msg("demo.customers.blocked"),
})

let invoiceNumber = 2026_0100

/** Invoicing needs the customer's tax id: off with the reason until it's there, for people and agents alike. */
export const issueInvoice = defineAction<Customer, void, { number: string }>(customers, {
  id: "customers.issueInvoice",
  label: "Issue invoice",
  can: (context) =>
    both(
      writes(context),
      () => (context.row?.taxId ?? "") !== "" || { allowed: false, reason: msg("demo.customers.taxIdMissing") },
    ),
  run: async (_row, _input, { signal }) => {
    await new Promise((resolve) => setTimeout(resolve, 400))
    signal.throwIfAborted()
    invoiceNumber += 1
    return { number: `INV-${String(invoiceNumber)}` }
  },
  success: (result) => msg("demo.customers.invoiceIssued", { number: result.number }),
})
