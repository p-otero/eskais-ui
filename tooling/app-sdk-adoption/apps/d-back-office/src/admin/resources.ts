import { data, datetimeField, defineResource, ErrorFormat, hasMany, msg, restService, withUi } from "@eskais/app-sdk"
import { defineWorkflow } from "@eskais/app-sdk/features"
import { z } from "zod"

import { lazyControl } from "@/components/ui/field-parts"
import { choice, money, relation, text } from "@/components/ui/fields"

import { WaitingCell } from "../waiting-cell"

import { agentApprovalLimit, Permission } from "./permissions"
import { customer, customerTier, order, orderStatus, type Customer, type Order } from "./schemas"

const waiting = withUi(datetimeField, {
  cell: WaitingCell,
  control: lazyControl<string>(() => import("@/components/ui/field-datetime-control")),
})

export const customers = defineResource<Customer>()("customers", {
  one: "Customer",
  other: "Customers",
  schema: customer,
  service: restService("/api/customers", { errorFormat: ErrorFormat.rest, batch: true }),
  title: (row) => row.name,
  fields: {
    id: data(z.number()),
    name: text({ label: "Name", required: true, sortable: true }),
    email: text({ label: "Email", required: true }),
    tier: choice(customerTier, { label: "Tier", required: true }),
  },
  related: { orders: hasMany("orders", { foreignKey: "customerId" }) },
})

export const orders = defineResource<Order>()("orders", {
  one: "Order",
  other: "Orders",
  schema: order,
  service: restService("/api/orders", { errorFormat: ErrorFormat.rest }),
  title: (row) => row.number,
  fields: {
    id: data(z.number()),
    number: text({ label: "Number", sortable: true }),
    customerId: relation(() => customers, { label: "Customer", show: "name", load: true }),
    total: money({ label: "Total", sortable: true }),
    status: choice(orderStatus, { label: "Status", filter: true }),
    submittedAt: waiting({ label: "Submitted" }),
    reason: text({ label: "Reason", column: false }),
    approvedBy: data(z.array(z.string())),
  },
  actions: () => orderWorkflow.all(),
})

export const orderWorkflow = defineWorkflow({
  resource: orders,
  field: "status",
  states: orderStatus,
  final: [orderStatus.values.approved, orderStatus.values.rejected],
  transitions: {
    submit: { label: "Submit", from: [orderStatus.values.draft], to: orderStatus.values.submitted },
    approve: {
      label: "Approve",
      from: [orderStatus.values.submitted],
      to: orderStatus.values.approved,
      request: { path: "{id}/approve" },
      can: ({ has, user, row }) =>
        row.approvedBy.includes(user?.id ?? "")
          ? { allowed: false, reason: msg("orders.alreadyApproved") }
          : row.total <= agentApprovalLimit ||
            has(Permission.ordersApproveLarge) || { allowed: false, reason: msg("orders.needsManager") },
    },
    reject: {
      label: "Reject",
      from: [orderStatus.values.submitted],
      to: orderStatus.values.rejected,
      input: { reason: text({ label: "Reason", required: true, minLength: 3 }) },
      confirm: { tone: "destructive" },
    },
  },
})
