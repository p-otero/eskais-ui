// Spec: an action's input from field functions: what `run`, `check`, `defaults` and a translation get from it.
import { z } from "zod/mini"

import {
  ActionScope,
  data,
  defineAction,
  defineBulkAction,
  defineResource,
  defineValues,
  defineWords,
  translate,
} from "../../src/index.ts"
import { defineSettings } from "../../src/entry/settings.ts"
import { restService, TextFormat } from "../../src/index.ts"
import { choice, flag, money, number, text } from "./shown-fields.ts"

type Equal<A, B> = (<X>() => X extends A ? 1 : 2) extends <X>() => X extends B ? 1 : 2 ? true : false
type Expand<T> = { [K in keyof T]: T[K] }
type InputIn<A extends { readonly "~types"?: { readonly input: unknown } }> = NonNullable<A["~types"]>["input"]
const same = <_ extends true>() => undefined

export const refundReason = defineValues({ damaged: "Damaged", late: "Late", other: "Other" })

export const orders = defineResource("orders", {
  one: "Order",
  other: "Orders",
  service: restService("/api/orders"),
  title: (row) => row.number,
  fields: {
    id: data(z.number()),
    number: text({ label: "Order", readOnly: true }),
    total_cents: money({ label: "Total", readOnly: true }),
    refunded_cents: money({ label: "Refunded", readOnly: true }),
    stock: number({ label: "Stock", required: true, integer: true, min: 0 }),
  },
})

export const words = defineWords("orders-screen", {
  title: "Orders",
  overLeft: "More than what is left to refund.",
  refunded: "Refunded {amount}",
})

export const refund = defineAction(orders, {
  id: "orders.refund",
  label: "Refund",
  input: {
    amount_cents: money({ label: "Amount", required: true, min: 1 }),
    reason: choice(refundReason, { label: "Reason", required: true }),
    note: text({ label: "Note", format: TextFormat.multiline }),
  },
  defaults: (row) => ({ amount_cents: row.total_cents - row.refunded_cents }),
  check: ({ amount_cents }, { row }) =>
    amount_cents > row.total_cents - row.refunded_cents ? { amount_cents: words.overLeft } : undefined,
  hidden: { note: (values) => values.reason !== refundReason.values.other },
  request: { path: "{id}/refund", returns: z.object({ amount_cents: z.number() }) },
  success: (done) => words.refunded({ amount: done.amount_cents }),
})
same<
  Equal<Expand<InputIn<typeof refund>>, { amount_cents: number; reason: "damaged" | "late" | "other"; note?: string }>
>()
same<Equal<NonNullable<(typeof refund)["~types"]>["result"], { amount_cents: number }>>()

// Spec: a resource's own field, reused.
export const restock = defineAction(orders, {
  id: "orders.restock",
  label: "Restock",
  input: { stock: orders.fields.stock, note: text({ label: "Note" }) },
  defaults: (row) => ({ stock: row.stock }),
  check: ({ stock }, { row }) => (stock < row.stock ? { stock: "Restocking can't lower the stock." } : undefined),
  request: { path: "{id}/restock" },
})
same<Equal<Expand<InputIn<typeof restock>>, { stock: number; note?: string }>>()

// Spec: several rows, none, and a field only in the form.
export const close = defineBulkAction(orders, {
  id: "orders.close",
  label: "Close",
  input: { notify: flag({ label: "Tell the customer", required: true }) },
  each: (_row, { notify }) => Promise.resolve(same<Equal<typeof notify, boolean>>()),
})

export const invite = defineAction({
  id: "team.invite",
  label: "Invite",
  scope: ActionScope.global,
  input: {
    email: text({ label: "Email", format: TextFormat.email, required: true }),
    password: text({ label: "Password", format: TextFormat.password, required: true }),
    repeat: text({ label: "Repeat it", format: TextFormat.password, transient: true }),
  },
  check: ({ password, repeat }) => (password === repeat ? undefined : { repeat: "The passwords differ." }),
  run: (input) => Promise.resolve(input.email),
})
same<Equal<Expand<InputIn<typeof invite>>, { email: string; password: string }>>()

export const archive = defineAction(orders, {
  id: "orders.archive",
  label: "Archive",
  run: () => Promise.resolve(),
})
export const archiveEs = translate(archive, "es", { label: "Archivar" })

export const refundEs = translate(refund, "es", {
  label: "Reembolsar",
  fields: { amount_cents: "Importe", reason: "Motivo", note: "Nota" },
})

export const store = defineSettings({
  id: "store",
  label: "Store",
  fields: {
    name: text({ label: "Name", required: true }),
    rows: number({ label: "Rows per page", integer: true, min: 10, max: 100 }),
    reason: choice(refundReason, { label: "Usual reason" }),
  },
  defaults: { name: "", rows: 25, reason: refundReason.values.late },
  check: ({ name, rows }) => (name === "" && rows > 50 ? { rows: "Name the store first." } : undefined),
})
type StoreValues = ReturnType<typeof store.getSnapshot>["values"]
same<Equal<Expand<StoreValues>, { name: string; rows: number; reason: "damaged" | "late" | "other" }>>()

export const storeEs = translate(store, "es", {
  title: "Tienda",
  fields: { name: "Nombre", rows: "Filas por página", reason: "Motivo habitual" },
})
