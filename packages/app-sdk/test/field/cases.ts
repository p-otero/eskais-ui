import { z } from "zod/mini"

import {
  Column,
  data,
  defineResource,
  defineValues,
  Filter,
  Hidden,
  Idempotency,
  Loaded,
  readOnlyService,
  restService,
  SortDirection,
  TextFormat,
  textField,
  withUi,
  type CreateInput,
  type FieldsRow,
  type ListFilter,
  type NumberRange,
  type Row,
  type UpdateInput,
} from "../../src/index.ts"
import { choice, date, flag, group, lines, money, number, relation, relationTo, text } from "./shown-fields.ts"

const idField = () => data(z.number())
const absentLinesField = () => data(z.optional(z.array(z.string())))

type Equal<A, B> = (<X>() => X extends A ? 1 : 2) extends <X>() => X extends B ? 1 : 2 ? true : false
type Expand<T> = { [K in keyof T]: T[K] }
const compilesOnlyWhenSame = <_ extends true>() => undefined

const service = restService("/api/x")

export const segment = defineValues({ retail: "retail", wholesale: "wholesale", enterprise: "enterprise" })
type Segment = "retail" | "wholesale" | "enterprise"

export const customers = defineResource("customers", {
  one: "Customer",
  other: "Customers",
  service,
  title: (row) => row.name,
  fields: {
    id: data(z.number()),
    name: text({ label: "Name", required: true, sortable: true }),
    email: text({ label: "Email", format: TextFormat.email, required: true }),
    phone: text({ label: "Phone", column: Column.optional }),
    segment: choice(segment, { label: "Segment", required: true, filter: true }),
    credit_limit_cents: money({ label: "Credit limit", required: true, min: 0, column: Column.optional }),
    balance_cents: money({ label: "Balance", readOnly: true, sortable: true }),
    version: data(z.number()),
  },
  can: { create: ({ has }) => has("customers.edit") || Hidden, remove: Hidden },
  defaults: { credit_limit_cents: 0 },
  submit: { create: "Create customer" },
  idempotency: { create: Idempotency.key },
  defaultSort: [{ field: "name", direction: SortDirection.asc }],
})

compilesOnlyWhenSame<
  Equal<
    Expand<Row<typeof customers>>,
    {
      id: number
      name: string
      email: string
      phone: string
      segment: Segment
      credit_limit_cents: number
      balance_cents: number
      version: number
    }
  >
>()
compilesOnlyWhenSame<
  Equal<
    Expand<CreateInput<typeof customers>>,
    { name: string; email: string; segment: Segment; credit_limit_cents: number; phone?: string }
  >
>()
compilesOnlyWhenSame<
  Equal<keyof UpdateInput<typeof customers>, "name" | "email" | "phone" | "segment" | "credit_limit_cents">
>()
compilesOnlyWhenSame<Equal<Expand<ListFilter<typeof customers>>, { segment?: Segment }>>()

export const orders = defineResource("orders", {
  one: "Order",
  other: "Orders",
  service: readOnlyService(service),
  title: (row) => row.number,
  heading: (row) => `Order ${row.number}`,
  fields: {
    id: data(z.number()),
    number: text({ label: "Order" }),
    customer: relation(() => customers, { label: "Customer", show: "name" }),
    created_at: date({ label: "Date", sortable: true }),
    status: choice(segment, { label: "Status", filter: Filter.multiple }),
    lines: lines(
      {
        product_id: data(z.number()),
        quantity: number({ label: "Quantity" }),
        amount_cents: money({ label: "Amount" }),
      },
      { label: "Lines", loaded: Loaded.detail, column: false },
    ),
  },
  filters: { customer_id: data(z.number()), in_stock: flag({ label: "In stock only" }) },
  defaultSort: [{ field: "created_at", direction: SortDirection.desc }],
})
type OrderRow = Row<typeof orders>
const orderOfTheApp = z.object({ id: z.number(), lines: z.optional(z.array(z.string())) })
type RowWithAbsentLines = FieldsRow<{ id: ReturnType<typeof idField>; lines: ReturnType<typeof absentLinesField> }>
compilesOnlyWhenSame<Equal<RowWithAbsentLines, z.infer<typeof orderOfTheApp>>>()
compilesOnlyWhenSame<Equal<OrderRow["customer"], { id: number; name: string }>>()
compilesOnlyWhenSame<
  Equal<OrderRow["lines"], { product_id: number; quantity: number; amount_cents: number }[] | undefined>
>()
compilesOnlyWhenSame<
  Equal<Expand<ListFilter<typeof orders>>, { status?: Segment[]; customer_id?: number; in_stock?: boolean }>
>()

export const invoices = defineResource("invoices", {
  one: "Invoice",
  other: "Invoices",
  service,
  title: (row) => row.number,
  fields: {
    id: data(z.number()),
    number: text({ label: "Invoice", readOnly: true }),
    customer: relation(() => customers, { label: "Customer", show: "name", input: "customer_id", required: true }),
    issued_on: date({ label: "Issued", required: true, sortable: "issued", filter: true }),
    due_on: date({ label: "Due", required: true }),
    currency: data(z.string()),
    total_minor: money({ label: "Total", currencyField: "currency", required: true, filter: true }),
    paid_minor: money({ label: "Paid", currencyField: "currency", readOnly: true }),
    balance_minor: money({ label: "Balance", currencyField: "currency", computed: true }),
    margin_minor: money({ label: "Margin", readOnly: true, can: ({ has }) => has("invoices.pay") || Hidden }),
  },
  computed: { balance_minor: (row) => row.total_minor - row.paid_minor },
  check: (values, { row }) => ({
    ...(values.due_on !== undefined && values.due_on < values.issued_on ? { due_on: "Due before it was issued." } : {}),
    ...(row !== undefined && values.total_minor < row.paid_minor ? { total_minor: "Less than what's paid." } : {}),
  }),
  hidden: { due_on: (values, { row }) => values.issued_on === undefined && row === undefined },
  groups: [{ id: "dates", label: "Dates", fields: ["issued_on", "due_on"] }],
  defaultSort: [{ field: "issued_on", direction: SortDirection.desc }],
})
compilesOnlyWhenSame<
  Equal<
    Expand<CreateInput<typeof invoices>>,
    { customer_id: number; issued_on: string; total_minor: number; due_on?: string }
  >
>()
compilesOnlyWhenSame<
  Equal<Expand<ListFilter<typeof invoices>>, { issued_on?: { from?: string; to?: string }; total_minor?: NumberRange }>
>()

const backendCustomer = z.object({ id: z.number(), name: z.string(), credit: z.number(), internal_score: z.number() })
export const knownCustomers = defineResource<z.infer<typeof backendCustomer>>()("known-customers", {
  one: "Customer",
  other: "Customers",
  schema: backendCustomer,
  service,
  title: (row) => row.name,
  fields: { id: data(z.number()), name: text({ label: "Name", required: true }), credit: money({ label: "Credit" }) },
})
compilesOnlyWhenSame<Equal<Row<typeof knownCustomers>["internal_score"], number>>()

export const initials = withUi(textField, { cell: () => "AL", control: { load: () => Promise.resolve({}) } })

const drawnCell = () => "€"
export const drawn = withUi(money, { cell: drawnCell })({ required: true, currency: "EUR" })
compilesOnlyWhenSame<Equal<typeof drawn.ui.cell, typeof drawnCell>>()
const plainMoney = money()
compilesOnlyWhenSame<Equal<typeof drawn.ui.control, typeof plainMoney.ui.control>>()
compilesOnlyWhenSame<Equal<(typeof drawn)["~types"]["value"], number>>()
compilesOnlyWhenSame<Equal<(typeof drawn)["options"]["required"], true>>()

export const accounts = defineResource("accounts", {
  one: "Account",
  other: "Accounts",
  service,
  title: (row) => row.email,
  fields: {
    id: data(z.string()),
    email: text({ required: true }),
    password: text({ format: TextFormat.password, required: true }),
    again: text({ format: TextFormat.password, matches: "password" }),
  },
  check: (values) => (values.again === undefined ? { again: "Repeat it." } : undefined),
})
compilesOnlyWhenSame<Equal<keyof Row<typeof accounts>, "id" | "email" | "password">>()
compilesOnlyWhenSame<Equal<keyof CreateInput<typeof accounts>, "email" | "password">>()

export const members = defineResource("members", {
  one: "Member",
  other: "Members",
  service,
  title: (row) => row.name ?? "—",
  fields: {
    id: data(z.string()),
    name: initials({ label: "Name", nullable: true, display: (name) => name.toUpperCase() }),
    password: text({ format: TextFormat.password, transient: true }),
    skills: choice(segment, { multiple: true, filter: true }),
    team: relationTo("teams", z.object({ id: z.number(), name: z.string() }), { show: "name", required: true }),
    manager_id: relation(() => customers, { show: "name", load: true, nullable: true }),
    address: group({ city: text({ required: true }), zip: data(z.string()) }, { nullable: true }),
  },
})
compilesOnlyWhenSame<
  Equal<
    Expand<Row<typeof members>>,
    {
      id: string
      name: string | null
      skills: Segment[]
      team: { id: number; name: string }
      manager_id: number | null
      manager?: Row<typeof customers>
      address: { city: string; zip: string } | null
    }
  >
>()
compilesOnlyWhenSame<
  Equal<
    Expand<CreateInput<typeof members>>,
    {
      team: number
      name?: string | null
      skills?: Segment[]
      manager_id?: number | null
      address?: { city: string } | null
    }
  >
>()
compilesOnlyWhenSame<Equal<Expand<ListFilter<typeof members>>, { skills?: Segment }>>()
