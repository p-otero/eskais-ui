import {
  ActionScope,
  ActionTargetKind,
  belongsTo,
  ColumnKind,
  defineAction,
  defineCapability,
  defineResource,
  FilterKind,
  hasMany,
  MobileSlot,
  msg,
  ResourceAction,
  SortDirection,
  type ActionTarget,
} from "@eskais/app-sdk"
import { UsersIcon } from "lucide-react"

import { Tone } from "@/lib/tone"

import { countries } from "./countries"
import { NewCustomerScreen } from "./onboarding"
import { Op } from "./permissions"
import { customer, CustomerStatus, type Customer } from "./schemas"
import { customerService } from "./services"

export const customers = defineResource<Customer>()({
  key: "customers",
  icon: UsersIcon,
  schema: customer,
  service: customerService,
  title: (row) => row.name,
  description: (row) => row.email,
  relations: {
    country: belongsTo(() => countries, { key: "countryId" }),
    orders: hasMany("orders", { foreignKey: "customerId" }),
  },
  columns: [
    { key: "name", sortable: true, mobile: MobileSlot.title },
    { key: "email", mobile: MobileSlot.description },
    { key: "country.name", mobile: MobileSlot.meta },
    {
      key: "status",
      as: ColumnKind.status,
      tones: {
        [CustomerStatus.active]: Tone.success,
        [CustomerStatus.blocked]: Tone.destructive,
      },
    },
    { key: "createdAt", as: ColumnKind.relativeTime, sortable: true },
  ],
  fields: [{ key: "name" }, { key: "email" }, { key: "country" }, { key: "taxId" }, { key: "status" }],
  filters: [{ key: "status", as: FilterKind.select }, { key: "country" }],
  routes: { create: NewCustomerScreen },
  defaultSort: [{ field: "name", direction: SortDirection.asc }],
  audit: { createdAt: "createdAt", updatedAt: "updatedAt" },
  actions: (): readonly unknown[] => [issueInvoice, blockCustomer],
  can: (action, row) =>
    action === ResourceAction.remove && row?.status === CustomerStatus.active
      ? { allowed: false, reason: msg("demo.customers.blockFirst") }
      : true,
})

function customerIds(target: ActionTarget<Customer>) {
  if (target.kind === ActionTargetKind.row) return [target.row.id]
  if (target.kind === ActionTargetKind.rows) return target.rows.map((row) => row.id)
  return []
}

const setStatus =
  (status: Customer["status"]) =>
  async (target: ActionTarget<Customer>, _input: unknown, context: { signal: AbortSignal }) => {
    await Promise.all(customerIds(target).map((id) => customerService.update(id, { status }, context)))
  }

export const blockCustomer = defineAction<Customer>({
  id: "customers.block",
  resource: customers,
  scope: [ActionScope.row, ActionScope.bulk],
  requires: Op.write,
  confirm: {
    tone: Tone.destructive,
    title: msg("demo.customers.blockTitle"),
    description: msg("demo.customers.blockDescription"),
  },
  can: (row) =>
    row?.status === CustomerStatus.blocked ? { allowed: false, reason: msg("demo.customers.alreadyBlocked") } : true,
  run: setStatus(CustomerStatus.blocked),
  optimistic: (row) => ({ ...row, status: CustomerStatus.blocked }),
  undo: (target, _result, context) => setStatus(CustomerStatus.active)(target, undefined, context),
  success: msg("demo.customers.blocked"),
})

/** Invoicing needs the customer's tax id: off with the reason until it's there, for people and agents alike. */
export const invoiceable = defineCapability<Customer>({
  id: "customers.invoiceable",
  requires: (row) => (row.taxId ?? "") !== "",
  reason: msg("demo.customers.taxIdMissing"),
  permission: Op.write,
})

let invoiceNumber = 2026_0100

export const issueInvoice = defineAction<Customer, void, { number: string }>({
  id: "customers.issueInvoice",
  resource: customers,
  capabilities: [invoiceable],
  run: async (_target, _input, { signal }) => {
    await new Promise((resolve) => setTimeout(resolve, 400))
    signal.throwIfAborted()
    invoiceNumber += 1
    return { number: `INV-${String(invoiceNumber)}` }
  },
  success: (result) => msg("demo.customers.invoiceIssued", { number: result.number }),
})
