import { z } from "zod/mini"

import {
  data,
  defineAction,
  defineResource,
  restService,
  SortDirection,
  textField,
  translate,
  type AnyResource,
  type CreateInput,
  type ListFilter,
  type ShownFields,
  type Row,
  type UpdateInput,
  withUi,
} from "../../src/index.ts"
import { customers, invoices, orders } from "./cases.ts"
import { refund, refundReason, words } from "./action-cases.ts"
import { choice, lines, money, number, relation, text } from "./shown-fields.ts"

const service = restService("/api/x")
const named = { one: "", other: "", service, title: () => "" }

declare function pageOfTheRegistry<R extends AnyResource & { readonly fields: ShownFields }>(resource: R): void

export const m01 = defineResource("m01", {
  ...named,
  fields: { id: data(z.number()), name: text({ sortable: true }), email: text() },
  // @ts-expect-error -- sorting by a field that isn't there: Type '"emial"' is not assignable to type '"email" | "id" | "name"'.
  defaultSort: [{ field: "emial", direction: SortDirection.asc }],
})

const bare = defineResource("m03", { ...named, fields: { id: data(z.number()), name: textField() } })
pageOfTheRegistry(customers)
// @ts-expect-error -- a field from `@eskais/app-sdk`, which has no cell, in a table: Type '"Import the field from @/components/ui/fields: it brings its cell, control and filter"' is not assignable to type 'true'.
pageOfTheRegistry(bare)

// @ts-expect-error -- a resource without an id: Property '"A resource's fields need an id"' is missing in type '{ fields: … }'.
export const m04 = defineResource("m04", { ...named, fields: { name: text() } })

// @ts-expect-error -- a currency per row from a field that isn't there: Property '"currencyField names no field of this resource"' is missing in type '{ fields: … }'.
export const m05 = defineResource("m05", {
  ...named,
  fields: { id: data(z.number()), total: money({ currencyField: "curency" }), currency: data(z.string()) },
})

// @ts-expect-error -- filtering by a field that isn't a filter: Object literal may only specify known properties, and 'customer' does not exist in type 'FieldsFilter<…>'.
export const m06: ListFilter<typeof orders> = { customer: 3 }

// @ts-expect-error -- a value the enum doesn't have: Type '"vip"' is not assignable to type '"enterprise" | "retail" | "wholesale"'.
export const m07: ListFilter<typeof customers> = { segment: "vip" }

// @ts-expect-error -- a create without a required field: Property 'credit_limit_cents' is missing in type '{ name: string; … }' but required in type '{ … }'.
export const m08: CreateInput<typeof customers> = { name: "Ada", email: "ada@example.com", segment: "retail" }

// @ts-expect-error -- writing a read-only field: Object literal may only specify known properties, and 'balance_cents' does not exist in type 'FieldsUpdate<…>'.
export const m09: UpdateInput<typeof customers> = { balance_cents: 0 }

// @ts-expect-error -- a misspelled placeholder: Object literal may only specify known properties, but 'amout' does not exist in type '{ readonly amount: WordValue; }'.
export const m10 = words.refunded({ amout: 3 })

export const m11 = translate(words, "es", {
  title: "Pedidos",
  overLeft: "Más de lo que queda.",
  // @ts-expect-error -- a translation whose placeholder isn't the source's: Type '"Reembolsado {cantidad}"' is not assignable to type '… & WrongHoles<"Refunded {amount}">'.
  refunded: "Reembolsado {cantidad}",
})

// @ts-expect-error -- a catalog that leaves labels out: Type '{ amount_cents: string; }' is missing the following properties from type '{ … }': reason, note.
export const m12 = translate(refund, "es", { label: "Reembolsar", fields: { amount_cents: "Importe" } })

export const wrongWords = translate(orders, "es", {
  one: "Pedido",
  other: "Pedidos",
  fields: {
    number: "Pedido",
    // @ts-expect-error -- a word the field doesn't say: Type 'string' is not assignable to type 'Mistake<"The definition has no word \"description\"">'.
    customer: { label: "Cliente", description: "Quien paga" },
    created_at: "Fecha",
    // @ts-expect-error -- a value the list doesn't have: Type 'string' is not assignable to type 'Mistake<"The definition has no word \"vip\"">'.
    status: { label: "Estado", values: { vip: "Preferente" } },
    // @ts-expect-error -- a line's field that isn't there: Type 'string' is not assignable to type 'Mistake<"The definition has no word \"quantty\"">'.
    lines: { label: "Líneas", fields: { quantty: "Cantidad" } },
    in_stock: "Solo en existencias",
  },
})

export const wordsOfNoGroup = translate(orders, "es", {
  one: "Pedido",
  other: "Pedidos",
  fields: {
    number: "Pedido",
    customer: "Cliente",
    created_at: "Fecha",
    status: "Estado",
    lines: "Líneas",
    in_stock: "Solo en existencias",
  },
  // @ts-expect-error -- a group that isn't there: Type '{ dates: string; }' is not assignable to type 'Mistake<"The definition has no word \"groups\"">'.
  groups: { dates: "Fechas" },
})

export const wrongGroup = translate(invoices, "es", {
  one: "Factura",
  other: "Facturas",
  fields: {
    number: "Factura",
    customer: "Cliente",
    issued_on: "Emitida",
    due_on: "Vence",
    total_minor: "Total",
    paid_minor: "Pagado",
    margin_minor: "Margen",
    balance_minor: "Pendiente",
  },
  // @ts-expect-error -- a group's id misspelt: Type 'string' is not assignable to type 'Mistake<"The definition has no word \"datse\"">'.
  groups: { datse: "Fechas" },
})

export const m13 = defineAction(orders, {
  id: "m13",
  input: { amount_cents: money({ required: true }) },
  // @ts-expect-error -- a check's answer for a field the input doesn't have: Type '{ amount: string; }' has no properties in common with type '{ readonly amount_cents?: Text | undefined; }'.
  check: ({ amount_cents }) => (amount_cents < 0 ? { amount: "" } : undefined),
  request: { path: "{id}/x" },
})

export const m14 = defineAction(orders, {
  id: "m14",
  input: { amount_cents: money() },
  // @ts-expect-error -- a default of the wrong type: Type 'string' is not assignable to type 'number'.
  defaults: { amount_cents: "10" },
  request: { path: "{id}/x" },
})

// @ts-expect-error -- a value the enum doesn't have, in code: Argument of type '"lost"' is not assignable to parameter of type '"damaged" | "late" | "other"'.
export const m15 = refundReason.label("lost")

export const m16 = defineResource("m16", {
  ...named,
  // @ts-expect-error -- a relation that shows a field the other resource doesn't have: Type '"nmae"' is not assignable to type '"balance_cents" | "email" | … | "name" | …'.
  fields: { id: data(z.number()), customer: relation(() => customers, { show: "nmae" }) },
})

type Known = { id: number; name: string; balance_cents: number }
export const m17 = defineResource<Known>()("m17", {
  ...named,
  // @ts-expect-error -- a field whose value isn't the outside type's: Type 'Field<"text", string, …>' is not assignable to type 'AnyField & { "~types": { value: number } }'.
  fields: { id: data(z.number()), balance_cents: text() },
})

export const m18 = defineResource("m18", {
  ...named,
  fields: { id: data(z.number()) },
  // @ts-expect-error -- a verb resources don't have: Object literal may only specify known properties, and 'delete' does not exist in type 'ResourceCan<…>'.
  can: { delete: false },
})

export const m19 = defineResource("m19", {
  ...named,
  fields: { id: data(z.number()), total: money(), half: money({ computed: true }) },
  // @ts-expect-error -- a computed column whose value isn't its field's: Type 'string' is not assignable to type 'number'.
  computed: { half: (row) => String(row.total / 2) },
})

// @ts-expect-error -- the record's shape where the input's is sent: an invoice is created with `customer_id`: Property 'customer' does not exist on type 'FieldsCreate<…>'.
export type M20 = CreateInput<typeof invoices>["customer"]

export const m21 = defineAction(orders, {
  id: "m21",
  input: { reason: choice(refundReason, { required: true }) },
  // @ts-expect-error -- comparing with a value the enum doesn't have: This comparison appears to be unintentional because the types '"damaged" | "late" | "other"' and '"broken"' have no overlap.
  check: ({ reason }) => (reason === "broken" ? { reason: "" } : undefined),
  request: { path: "{id}/x" },
})

// @ts-expect-error -- permissions on what nothing shows: Argument of type '{ can: false; }' is not assignable to parameter of type '"data is never shown and takes no options: for a field some people see, use the function of what it holds (text, number, money, choice, relation, lines, group…), which takes `can`"'.
export const m22 = data(z.string(), { can: false })

// @ts-expect-error -- a plain boolean in a field's `can`: Type 'boolean' is not assignable to type '"A field's can answers true or Hidden: write has(…) || Hidden" | true | unique symbol'.
export const m23 = text({ can: ({ has }) => has("visits.diagnose") })

// @ts-expect-error -- a value typed twice that names no field beside it: Property '"matches names no other field of this form"' is missing in type '{ fields: … }' but required in type '{ readonly "matches names no other field of this form": "pasword"; }'.
export const m24 = defineResource("m24", {
  ...named,
  fields: { id: data(z.number()), password: text(), again: text({ matches: "pasword" }) },
})

// @ts-expect-error -- a computed field with nothing that works it out: Property 'computed' is missing in type '{ fields: … }' but required in type '{ readonly computed: { readonly half: unknown; }; }'.
export const m25 = defineResource("m25", {
  ...named,
  fields: { id: data(z.number()), half: money({ computed: true }) },
})

export const m26 = defineResource("m26", {
  ...named,
  fields: { id: data(z.number()), total: money(), half: money() },
  // @ts-expect-error -- a function for a field that doesn't say so: Type '() => number' is not assignable to type '"Say `computed: true` in this field: its value comes from the row"'.
  computed: { half: () => 1 },
})

// @ts-expect-error -- a filter over what only the browser knows: Property '"a computed field can't filter: the server doesn't have it"' is missing in type '{ fields: … }'.
export const m27 = defineResource("m27", {
  ...named,
  fields: { id: data(z.number()), half: money({ computed: true, filter: true }) },
  computed: { half: () => 1 },
})

export const m28 = defineResource("m28", {
  ...named,
  fields: { id: data(z.number()), half: money({ computed: true }), third: money({ computed: true }) },
  // @ts-expect-error -- a computed key no field has: Object literal may only specify known properties, but 'thrid' does not exist in type 'ComputedValues<…>'. Did you mean to write 'third'?
  computed: { half: () => 1, thrid: () => 1 },
})

export const m29 = defineResource("m29", {
  ...named,
  fields: { id: data(z.number()), half: money({ computed: true, sortable: true }) },
  computed: { half: () => 1 },
  // @ts-expect-error -- asking the server to sort by what it doesn't have: Type '"half"' is not assignable to type '"id"'.
  defaultSort: [{ field: "half", direction: SortDirection.asc }],
})

// @ts-expect-error -- typed twice inside a line: Property '"matches is for the record's own fields, not for a line's or a group's"' is missing in type '{ fields: … }'.
export const m30 = defineResource("m30", {
  ...named,
  fields: { id: data(z.number()), lines: lines({ price: money(), again: text({ matches: "price" }) }) },
})

// @ts-expect-error -- the same in an action's input: Property '"matches names no other field of this form"' is missing in type '{ input: … }' but required in type '{ readonly "matches names no other field of this form": "passwrd"; }'.
export const m31 = defineAction({
  id: "m31",
  input: { password: text({ required: true }), again: text({ matches: { field: "passwrd", message: "No." } }) },
  run: () => Promise.resolve(),
})

// @ts-expect-error -- two that repeat each other: Property '"matches names a field that repeats another one itself"' is missing in type '{ fields: … }'.
export const repeatsBoth = defineResource("repeats-both", {
  ...named,
  fields: { id: data(z.number()), password: text({ matches: "again" }), again: text({ matches: "password" }) },
})

// @ts-expect-error -- the same in an action's input: Property '"matches names a field that repeats another one itself"' is missing in type '{ input: … }'.
export const repeatsBothTyped = defineAction({
  id: "repeats-both",
  input: { password: text({ matches: { field: "again", message: "No." } }), again: text({ matches: "password" }) },
  run: () => Promise.resolve(),
})

// @ts-expect-error -- a part a field doesn't have: No overload matches this call.
export const m32 = withUi(money, { cel: () => null })

// @ts-expect-error -- one part of a field that has none: Type '"Import the field from @/components/ui/fields: it brings its cell, control and filter"' is not assignable to type 'true'.
export const m33 = withUi(textField, { cell: () => null })

// @ts-expect-error -- the computed column isn't in the record.
export type M34 = Row<typeof m35>["half"]
export const m35 = defineResource("m35", {
  ...named,
  fields: { id: data(z.number()), total: money(), half: money({ computed: true, sortable: "half_minor" }) },
  computed: { half: (row) => row.total / 2 },
  defaultSort: [{ field: "half", direction: SortDirection.asc }],
})

// @ts-expect-error -- a line's computed field with nothing that works it out: Property '"a computed field of a line or a group needs its function in their `computed`"' is missing in type '{ fields: … }'.
export const m41 = defineResource("m41", {
  ...named,
  fields: { id: data(z.number()), lines: lines({ price: money(), half: money({ computed: true }) }) },
})

// @ts-expect-error -- a function for a line's field that doesn't say so: Type '() => number' is not assignable to type '"Say `computed: true` in this field: its value comes from the row"'.
export const m42 = lines({ price: money() }, { computed: { price: () => 1 } })

// @ts-expect-error -- a line's computed value that isn't its field's: Type 'string' is not assignable to type 'number'.
export const m43 = lines({ half: money({ computed: true }) }, { computed: { half: () => "1" } })

// @ts-expect-error -- a computed key no line has: Type 'number' is not assignable to type 'never'.
export const m44 = lines({ half: money({ computed: true }) }, { computed: { half: () => 1, hlaf: () => 1 } })

export const m45 = choice([
  { value: 1, label: "One" },
  // @ts-expect-error -- texts and numbers in one list: Type 'string' is not assignable to type '1'.
  { value: "many", label: "Many" },
])

const mixed = [
  { value: 1, label: "One" },
  { value: "many", label: "Many" },
]
// @ts-expect-error -- the same list, declared before: Type 'string' is not assignable to type 'number'.
export const m46 = choice(mixed)

export const displaysRow = defineResource("displays-row", {
  ...named,
  fields: {
    id: data(z.number()),
    name: text({ display: (name, row: { email: string }) => name || row.email }),
    email: text({ required: true }),
    items: lines({
      sku: text({ display: (sku, line: { units: number }) => `${sku} × ${String(line.units)}` }),
      units: number({ required: true }),
    }),
  },
})

// @ts-expect-error -- a `display` that reads what the record hasn't: Property '"display reads what this field's row doesn't have"' is missing.
export const displaysNothing = defineResource("displays-nothing", {
  ...named,
  fields: { id: data(z.number()), name: text({ display: (name, row: { email: string }) => name || row.email }) },
})

// @ts-expect-error -- a line's `display` reads the line, not its record.
export const displaysRecord = defineResource("displays-record", {
  ...named,
  fields: {
    id: data(z.number()),
    email: text({ required: true }),
    items: lines({ sku: text({ display: (sku, line: { email: string }) => sku || line.email }) }),
  },
})

// @ts-expect-error -- nor does the definition take it.
export const displaysUntyped = defineResource("displays-untyped", {
  ...named,
  fields: {
    id: data(z.number()),
    // @ts-expect-error -- the row's type is said: Property 'email' does not exist on type 'never'.
    name: text({ display: (name, row) => (name ? name : String(row.email)) }),
  },
})
