import {
  ActionScope,
  data,
  defineAction,
  defineResource,
  ErrorFormat,
  Hidden,
  MoneyUnits,
  restService,
  TextFormat,
} from "@eskais/app-sdk"
import { z } from "zod"

import { choice, date, money, text } from "@/components/ui/fields"

import { planValues } from "./plans"
import {
  invoice,
  invoiceStatus,
  member,
  memberRole,
  project,
  subscription,
  type Invoice,
  type Member,
  type Project,
  type Subscription,
} from "./schemas"

const rest = { errorFormat: ErrorFormat.rest } as const

const memberFields = {
  name: text({ label: "Name", required: true, sortable: true }),
  email: text({ label: "Email", required: true, format: TextFormat.email }),
  role: choice(memberRole, { label: "Role", required: true }),
}

export const members = defineResource<Member>()("members", {
  one: "Member",
  other: "Members",
  schema: member,
  service: restService<Member, number>("/api/members", rest),
  title: (row) => row.name,
  fields: { id: data(z.number()), ...memberFields },
})

export const projects = defineResource<Project>()("projects", {
  one: "Project",
  other: "Projects",
  schema: project,
  service: restService("/api/projects", rest),
  title: (row) => row.name,
  fields: { id: data(z.number()), name: text({ label: "Name", required: true, sortable: true }) },
})

export const invoices = defineResource<Invoice>()("invoices", {
  one: "Invoice",
  other: "Billing",
  schema: invoice,
  service: restService("/api/invoices", rest),
  title: (row) => row.number,
  fields: {
    id: data(z.number()),
    number: text({ label: "Number", sortable: true }),
    amount: money({ label: "Amount", currency: "EUR", units: MoneyUnits.minor }),
    status: choice(invoiceStatus, { label: "Status", filter: true }),
    issuedAt: date({ label: "Issued", sortable: true }),
  },
  actions: () => [retryPayment],
})

export const subscriptions = defineResource<Subscription>()("subscription", {
  one: "Subscription",
  other: "Subscriptions",
  schema: subscription,
  service: restService("/api/subscription", rest),
  title: (row) => row.plan,
  fields: {
    id: data(z.number()),
    plan: choice(planValues, { label: "Plan" }),
    renewsAt: date({ label: "Renews" }),
    cardLast4: text({ label: "Card" }),
  },
})

/** The workspace has one subscription; the backend keeps it as record 1. */
export const currentSubscription = 1

export const retryPayment = defineAction(invoices, {
  id: "invoices.retry",
  label: "Retry payment",
  can: ({ row }) => row?.status === invoiceStatus.values.failed || Hidden,
  request: { path: "{id}/retry" },
})

export const changePlan = defineAction(subscriptions, {
  id: "subscription.changePlan",
  label: "Change plan",
  input: { plan: choice(planValues, { label: "Plan", required: true }) },
  defaults: (row) => ({ plan: row?.plan }),
  request: { path: "{id}/change" },
  invalidates: () => [subscriptions, members, projects],
})

export const inviteMember = defineAction(members, {
  id: "members.invite",
  label: "Invite",
  scope: ActionScope.global,
  input: memberFields,
  defaults: { role: memberRole.values.member },
  run: (input, context) => members.service.create(input, context),
  invalidates: () => [members],
})
