import { beforeEach, expect, expectTypeOf, test, vi } from "vitest"
import { z } from "zod/mini"

import {
  Column,
  ColumnKind,
  type CreateInput,
  data,
  defineApp,
  defineLocale,
  defineResource,
  defineValues,
  defineView,
  DecisionKind,
  FieldKind,
  FilterKind,
  FormStage,
  hasMany,
  Hidden,
  type ListFilter,
  Loaded,
  memoryRouter,
  JsonType,
  memoryService,
  restService,
  MoneyUnits,
  NumberOp,
  recordSchema,
  ResourceAction,
  RowsMode,
  type Row,
  SortDirection,
  Stage,
  TextFormat,
  translate,
} from "../../src/index.ts"
import { createSchema, rowSchema } from "../../src/openapi/json-schema.ts"
import { bodyOf } from "../../src/field/body-of.ts"
import { defineSettings } from "../../src/entry/settings.ts"
import { assumeType } from "../../src/core/assume.ts"
import { withoutTransientSchema } from "../../src/forms/field-checks.ts"
import { matchesFilter } from "../../src/services/memory-query.ts"
import { filterableKeys } from "../../src/next/server/handler-route.ts"
import { isFunction } from "../../src/core/guards.ts"
import { setAppMoney } from "../../src/money/app-money.ts"
import { formSchemaOf } from "../../src/resource/form-schema.ts"
import { fieldValueOf } from "../../src/resource/related.ts"
import { relatedTitleOf } from "../../src/resource/related-title.ts"
import { issuePath, validate } from "../../src/resource/schema.ts"
import { choice, date, flag, group, lines, money, number, relation, text } from "./shown-fields.ts"

const service = memoryService<{ id: number }, number>(z.object({ id: z.number() }), { rows: [] })
const segment = defineValues({ retail: "Retail", wholesale: { label: "Wholesale", tone: "info" } })

const customers = defineResource("customers", {
  one: "Customer",
  other: "Customers",
  service,
  title: (row) => row.name,
  fields: {
    id: data(z.number()),
    name: text({ label: "Name", required: true, sortable: true }),
    email: text({ label: "Email", format: TextFormat.email, column: false }),
    segment: choice(segment, { label: "Segment", required: true, filter: true }),
    phone: text({ column: Column.optional, display: (value) => `+${value}` }),
    credit_cents: money({ label: "Credit", min: 0, only: Stage.create }),
    password: text({ format: TextFormat.password }),
  },
  can: { remove: Hidden, update: ({ row }) => row?.name !== "Closed" },
  submit: { create: "Add customer", update: "Save customer" },
})

const invoices = defineResource("invoices", {
  one: "Invoice",
  other: "Invoices",
  service: restService("/api/invoices"),
  title: (row) => row.number,
  fields: {
    id: data(z.string()),
    number: text({ label: "Invoice", readOnly: true }),
    customer: relation(() => customers, { show: "name", input: "customer_id", required: true, filter: true }),
    issued_on: date({ label: "Issued", required: true, sortable: "issued", filter: true }),
    due_on: date({ label: "Due", required: true }),
    currency: data(z.string()),
    total: money({ currencyField: "currency", required: true, filter: true, min: 100 }),
    lines: lines(
      { sku: data(z.string()), quantity: number({ label: "Units", integer: true, required: true }), price: money({}) },
      { label: "Lines", loaded: Loaded.detail, column: false },
    ),
    half: money({ label: "Half", computed: true }),
    address: group({ city: text({ label: "Town", required: true }) }, { nullable: true, column: false }),
  },
  computed: { half: (row) => row.total / 2 },
  filters: { overdue: flag({ label: "Overdue" }), region: data(z.string()) },
  check: (values, { row }) => ({
    ...(values.due_on !== undefined && values.due_on < values.issued_on ? { due_on: "Due before it was issued." } : {}),
    ...(row !== undefined && values.total < row.total ? { total: "Less than before." } : {}),
  }),
  hidden: { due_on: (values) => values.issued_on === undefined },
  locked: { total: (_values, { row }) => row?.number === "locked" },
  groups: [{ id: "dates", label: "Dates", fields: ["due_on", "issued_on"] }],
})

beforeEach(() => {
  setAppMoney({ currency: "EUR", units: MoneyUnits.minor })
})

const keysOf = (all: readonly { key: string }[]) => all.map((each) => each.key)
const fieldOf = (key: string, stage: FormStage = FormStage.create) =>
  invoices.formFields(stage).find((field) => field.key === key)
const issuesOf = async (schema: Parameters<typeof validate>[0] | undefined, value: unknown) =>
  schema === undefined
    ? []
    : ((await validate(schema, value)).issues ?? []).map((each) => [issuePath(each), each.message])

test("the list's columns are the fields it shows, in order, each with its components", () => {
  expect(customers.columns().map(({ key, label, kind, hidden }) => [key, label, kind, hidden])).toEqual([
    ["name", "Name", ColumnKind.text, false],
    ["segment", "Segment", ColumnKind.status, false],
    ["phone", "Phone", ColumnKind.text, true],
    ["credit_cents", "Credit", ColumnKind.currency, false],
  ])
  const [name, tier, phone] = customers.columns()
  expect(name).toMatchObject({ sortField: "name", ui: { "~kit": true } })
  expect(tier).toMatchObject({
    options: [
      { value: "retail", label: "Retail" },
      { value: "wholesale", label: "Wholesale" },
    ],
    tones: { wholesale: "info" },
  })
  const row = assumeType<Row<typeof customers>>({ id: 1 })
  expect(phone?.display?.("34", row)).toBe("+34")
  expect(phone?.display?.(null, row)).toBe("")
})

test("the record's page has what the list leaves out, never a password", () => {
  expect(keysOf(customers.recordColumns())).toEqual(["name", "email", "segment", "phone", "credit_cents"])
  expect(keysOf(invoices.recordColumns())).toEqual([
    "number",
    "customer",
    "issued_on",
    "due_on",
    "total",
    "lines",
    "half",
    "address",
  ])
  const detail = invoices.recordColumns().find((column) => "columns" in column)
  expect(detail?.columns?.map(({ key, label, ui }) => [key, label, ui?.["~kit"]])).toEqual([
    ["quantity", "Units", true],
    ["price", "Price", true],
  ])
})

test("a screen names a column the list leaves out", () => {
  expect(customers.columns(["email", { key: "name", label: "Who" }]).map(({ label }) => label)).toEqual([
    "Email",
    "Who",
  ])
})

test("a form writes what its stage writes, a relation under its input", () => {
  expect(keysOf(customers.formFields(FormStage.create))).toEqual([
    "name",
    "email",
    "segment",
    "phone",
    "credit_cents",
    "password",
  ])
  expect(keysOf(customers.formFields(FormStage.edit))).not.toContain("credit_cents")
  expect(keysOf(invoices.formFields(FormStage.create))).toEqual([
    "customer_id",
    "due_on",
    "issued_on",
    "total",
    "lines",
    "address",
  ])
  expect(fieldOf("customer_id")).toMatchObject({
    field: "customer",
    label: "Customer",
    kind: FieldKind.resource,
    required: true,
    ui: { "~kit": true },
  })
  expect(fieldOf("due_on")).toMatchObject({ group: "Dates" })
  expect(fieldOf("lines")?.fields?.map(({ key, required }) => [key, required])).toEqual([
    ["quantity", true],
    ["price", false],
  ])
  expect(fieldOf("due_on")?.hidden({})).toBe(true)
  expect(fieldOf("total")?.readOnly(assumeType({ number: "locked" }))).toBe(true)
  expect(fieldOf("total")?.readOnly(assumeType({ number: "1" }))).toBe(false)
})

test("the filters are the fields that filter, then those apart, but for data", () => {
  expect(invoices.filters().map(({ key, kind }) => [key, kind])).toEqual([
    ["customer_id", FilterKind.resource],
    ["issued_on", FilterKind.dateRange],
    ["total", FilterKind.numberRange],
    ["overdue", FilterKind.boolean],
  ])
})

test("a row carries its relation, and a form starts from its id", () => {
  const row = { id: "1", customer: { id: 7, name: "Ada" } }
  const field = fieldOf("customer_id")!
  expect(fieldValueOf(field, row)).toBe(7)
  expect(relatedTitleOf(field.relation!, row.customer, { session: undefined })).toBe("Ada")
  expect(invoices.columns().find((column) => column.key === "issued_on")?.sortField).toBe("issued")
})

test("a line starts from its relation's id, and keeps what the form doesn't show", () => {
  const orders = defineResource("line-relations", {
    one: "Order",
    other: "Orders",
    service,
    title: () => "",
    fields: {
      id: data(z.number()),
      lines: lines({ customer: relation(() => customers, { show: "name", input: "customer_id" }) }),
    },
  })
  const [field] = orders.formFields(FormStage.create)
  const row = { lines: [{ id: 4, customer: { id: 7, name: "Ada" } }, { customer_id: 8 }] }
  expect(fieldValueOf(field!, row)).toEqual([{ id: 4, customer_id: 7 }, { customer_id: 8 }])
})

test("money reads the app's currency and units, or the row's own, never the app's for a row that lacks it", () => {
  const [, , , credit] = customers.columns()
  expect(credit).toMatchObject({ currency: "EUR", minorUnits: true })
  const total = invoices.columns().find((column) => column.key === "total")
  const currency = (row: unknown) => (isFunction(total?.currency) ? total.currency(row) : total?.currency)
  expect(currency({ currency: "USD" })).toBe("USD")
  expect(currency({})).toBeUndefined()
})

test("the app says its money once, also after its resources are defined", () => {
  defineApp({ money: { currency: "USD", units: MoneyUnits.major } })
  expect(customers.columns()[3]).toMatchObject({ currency: "USD" })
  expect(customers.columns()[3]?.minorUnits).not.toBe(true)
})

test("money whose units or currency no one said fails with the line to write", async () => {
  vi.resetModules()
  const { withMoney } = await import("../../src/money/app-money.ts")
  expect(() => withMoney({}, { currency: "EUR" }, "invoices.fields.total").minorUnits).toThrow(
    '"invoices.fields.total" is money, and nothing says its units. Say it once for the app, defineApp({ money: { currency: "EUR", units: MoneyUnits.minor } })',
  )
  expect(() => withMoney({}, { units: MoneyUnits.minor }, "total").currency).toThrow("nothing says its currency")
})

test("numbers, money and dates filter by a range however they say it", () => {
  const readings = defineResource("readings", {
    one: "Reading",
    other: "Readings",
    service,
    title: (row) => String(row.id),
    fields: { id: data(z.number()), value: number({ filter: true }), taken_on: date({ filter: true }) },
  })
  const filter: ListFilter<typeof readings> = {
    value: { op: NumberOp.between, min: 1, max: 2 },
    taken_on: { from: "2026-01-01" },
  }
  expect(readings.filters().map(({ key, kind }) => [key, kind])).toEqual([
    ["value", FilterKind.numberRange],
    ["taken_on", FilterKind.dateRange],
  ])
  expect(matchesFilter({ value: 2, taken_on: "2026-02-01" }, filter)).toBe(true)
  expect(matchesFilter({ value: 3, taken_on: "2026-02-01" }, filter)).toBe(false)
})

test("a backend takes the filters that aren't shown", () => {
  expect(filterableKeys(invoices, {}).has("region")).toBe(true)
})

function openedVisits(search: string) {
  const visits = defineResource("visits", {
    one: "Visit",
    other: "Visits",
    service,
    title: () => "",
    fields: { id: data(z.number()) },
    filters: { customer_id: data(z.number()), code: data(z.string()) },
  })
  const router = memoryRouter(`/visits${search}`)
  const view = defineView(visits)
  view.attach({ router })
  return { view, router }
}

test("a link keeps a filter that isn't shown, as its schema takes it", () => {
  const { view, router } = openedVisits("?customer_id=7&code=007")
  expect(view.getSnapshot().state.filter).toEqual({ customer_id: 7, code: "007" })
  view.setPage(2)
  expect(router.location().search).toContain("customer_id=7")
  expect(openedVisits("?customer_id=seven").view.getSnapshot().state.filter).toEqual({})
})

test("a create's schema checks each value, then the rules over several", async () => {
  const values = { customer_id: 7, issued_on: "2026-01-02", due_on: "2026-01-01", total: 50 }
  const schema = formSchemaOf(invoices, FormStage.create, Object.keys(values), { record: { currency: "EUR" } })
  expect((await issuesOf(schema, {})).map(([path]) => path)).toEqual(["customer_id", "issued_on", "total"])
  expect(await issuesOf(schema, { ...values, total: 100, due_on: undefined })).toEqual([
    ["due_on", "This field is required."],
  ])
  expect(await issuesOf(schema, values)).toEqual([["total", "Enter 1 or more."]])
  expect(await issuesOf(schema, { ...values, total: 100 })).toEqual([["due_on", "Due before it was issued."]])
  expect(await issuesOf(schema, { ...values, total: 100, due_on: "2026-02-30" })).toEqual([
    ["due_on", "Enter a valid value."],
  ])
  const nested = formSchemaOf(invoices, FormStage.create, ["lines"])
  expect(await issuesOf(nested, { lines: [{ quantity: 1 }, { quantity: 1.5 }] })).toEqual([
    ["lines.1.quantity", "Enter a whole number."],
  ])
})

test("an edit's rules read the record under a value changed alone", async () => {
  const row = {
    number: "1",
    customer: { id: 7, name: "Ada" },
    issued_on: "2026-01-02",
    due_on: "2026-01-09",
    currency: "EUR",
    total: 200,
  }
  const schema = formSchemaOf(invoices, FormStage.edit, ["total"], { record: row })
  expect(await issuesOf(schema, { ...row, total: 150 })).toEqual([["total", "Less than before."]])
  expect(await issuesOf(schema, { ...row, total: 250 })).toEqual([])
  const issued = formSchemaOf(invoices, FormStage.edit, ["issued_on"], { record: row })
  expect(await issuesOf(issued, { issued_on: "2026-02-01" })).toEqual([["", "Due before it was issued."]])
})

test("can answers per verb", () => {
  const row = assumeType<Row<typeof customers>>({ id: 1, name: "Closed" })
  expect(customers.check(ResourceAction.update, row).kind).toBe(DecisionKind.denied)
  expect(customers.check(ResourceAction.remove).kind).toBe(DecisionKind.denied)
  expect(customers.submitLabel(FormStage.edit)).toBe("Save customer")
})

test("its schemas read as JSON Schema, and the id's type parses the URL", () => {
  expect(customers.parseId("7")).toBe(7)
  expect(invoices.parseId("7")).toBe("7")
  expect(createSchema(invoices)).toMatchObject({
    properties: { customer_id: { type: "number" }, total: { type: "integer", minimum: 100 } },
    required: ["customer_id", "issued_on", "total"],
  })
  expect(rowSchema(invoices)).toMatchObject({
    properties: { customer: { type: "object", required: ["id", "name"] }, lines: { type: "array" } },
  })
})

test("a record's schema takes what the backend sends and refuses what it left out", async () => {
  const schema = recordSchema(customers.fields)
  const row = { id: 1, name: "Ada", email: "", segment: "retail", phone: "", credit_cents: 0, password: "", extra: 1 }
  const { password: _password, ...rest } = row
  expect(await validate(schema, row)).toEqual({ value: row })
  expect(await issuesOf(schema, { ...rest, password: "", segment: "vip" })).toEqual([
    ["segment", "Enter a valid value."],
  ])
})

test("a translation words the definition, and the inline words stay for the rest", async () => {
  const words = {
    one: "Cliente",
    other: "Clientes",
    fields: {
      name: "Nombre",
      email: "Correo",
      segment: "Segmento",
      phone: "Teléfono",
      credit_cents: "Crédito",
      password: "Contraseña",
    },
  }
  const es = defineLocale("es", {
    words: { customers: () => Promise.resolve({ default: [translate(customers, "es", words)] }) },
  })
  await es.scopes?.load()
  const local = customers.in(es.scopes?.latest())
  expect(local.label(2)).toBe("Clientes")
  expect(local.columns()[0]?.label).toBe("Nombre")
  expect(local.fieldLabel("email")).toBe("Correo")
  expect(customers["~words"]).toMatchObject({ one: "Customer", fields: { name: "Name" } })
})

const accounts = defineResource("accounts", {
  one: "Account",
  other: "Accounts",
  service,
  title: (row) => row.email,
  fields: {
    id: data(z.number()),
    email: text({ label: "Email", required: true }),
    password: text({ format: TextFormat.password, required: true }),
    repeated: text({ format: TextFormat.password, transient: true }),
  },
  related: { orders: hasMany(() => invoices, { foreignKey: "customer_id", mode: RowsMode.inline }) },
  check: (values) => (values.password === values.repeated ? {} : { repeated: "The passwords differ." }),
})

test("a rule reads a field that's only in the form, which isn't sent", async () => {
  const fields = accounts.formFields(FormStage.create)
  const formSchema = formSchemaOf(accounts, FormStage.create, keysOf(fields))
  const schema = formSchema && withoutTransientSchema(formSchema, fields)
  const values = { email: "ada@example.com", password: "one" }
  expect(await issuesOf(schema, { ...values, repeated: "two" })).toEqual([["repeated", "The passwords differ."]])
  expect(await validate(schema!, { ...values, repeated: "one" })).toEqual({ value: values })
})

test("rows of another resource edited in the form come after its fields", () => {
  const last = accounts.formFields(FormStage.edit).at(-1)
  expect(last).toMatchObject({ key: "orders", kind: FieldKind.rows })
})

const defineWithLoadedLine = () =>
  defineResource("baskets", {
    one: "Basket",
    other: "Baskets",
    service,
    title: () => "",
    fields: {
      id: data(z.number()),
      lines: lines({ product_id: relation(() => customers, { show: "name", load: true }) }, {}),
    },
  })

test("a line's relation can't be read apart, and says what to do", () => {
  expect(defineWithLoadedLine).toThrow('"lines.product_id" can\'t be loaded apart')
})

test("a list opens sorted by the server's name for the field, also one whose header offers no sort", () => {
  const shipments = defineResource("shipments", {
    one: "Shipment",
    other: "Shipments",
    service,
    title: (row) => String(row.id),
    fields: {
      id: data(z.number()),
      sent_on: date({ label: "Sent", sortable: "sent" }),
      due_on: date({ label: "Due" }),
    },
    defaultSort: [
      { field: "sent_on", direction: SortDirection.desc },
      { field: "due_on", direction: SortDirection.asc },
    ],
  })
  expect(shipments.defaultSort).toEqual([
    { field: "sent", direction: SortDirection.desc },
    { field: "due_on", direction: SortDirection.asc },
  ])
  expect(shipments.columns().map(({ sortField }) => sortField)).toEqual(["sent", undefined])
})

test("a form tells whole numbers from decimals: an integer, and money in minor units", () => {
  const typed = defineResource("parcels", {
    one: "Parcel",
    other: "Parcels",
    service: memoryService(z.object({ id: z.number() }), { rows: [] }),
    title: (row) => String(row.id),
    fields: {
      id: data(z.number()),
      pieces: number({ integer: true }),
      weight: number(),
      fee: money({ currency: "EUR", units: MoneyUnits.minor }),
      declared: money({ currency: "EUR", units: MoneyUnits.major }),
    },
  })
  expect(typed.formFields(FormStage.create).map(({ key, valueType }) => [key, valueType])).toEqual([
    ["pieces", JsonType.integer],
    ["weight", JsonType.number],
    ["fee", JsonType.integer],
    ["declared", JsonType.number],
  ])
})

test("an action's input and settings keep only what their fields name", async () => {
  const settings = defineSettings({
    id: "parcels",
    fields: { depot: text() },
    defaults: { depot: "Lugo" },
    storage: {
      get: () => Promise.resolve({ depot: "Vigo", version: 3 }),
      set: (_key, value) => Promise.resolve(value),
    },
    version: "version",
  })
  await settings.load()
  expect(settings.getSnapshot()).toMatchObject({ version: 3 })
  expect(settings.getSnapshot().values).toEqual({ depot: "Vigo" })
  const input = bodyOf({ note: text() }, Stage.create)
  expect(await validate(input, { note: "Now", admin: true })).toEqual({ value: { note: "Now" } })
})

test("a choice over numbers offers their text, and the record and its bodies hold numbers", () => {
  const levels = [
    { value: 1, label: "High" },
    { value: 2, label: "Low" },
  ]
  const tasks = defineResource("levelled-tasks", {
    one: "Task",
    other: "Tasks",
    service: restService("/api/tasks"),
    title: (row) => `Level ${String(row.level + 1)}`,
    fields: {
      id: data(z.number()),
      level: choice(levels, { required: true }),
      also: choice(levels, { multiple: true }),
    },
  })
  const [level, also] = tasks.formFields(FormStage.create)
  expect(level).toMatchObject({ valueType: JsonType.number, options: [{ value: "1", label: "High" }, { value: "2" }] })
  expect(also).toMatchObject({ valueType: JsonType.array, itemType: JsonType.number })
  expect(createSchema(tasks)).toMatchObject({ properties: { level: { type: "number", enum: [1, 2] } } })
})

test("a rule reads a field that only an edit asks, and a create's body has none", async () => {
  const tickets = defineResource("stage-tickets", {
    one: "Ticket",
    other: "Tickets",
    service: memoryService({ rows: [{ id: 1, subject: "No heat", closed: false, reason: null }] }),
    title: (row) => row.subject,
    fields: {
      id: number(),
      subject: text({ required: true }),
      closed: flag(),
      reason: text({ only: Stage.update, nullable: true }),
    },
    hidden: { reason: (values) => values.closed !== true && (values.reason ?? "") === "" },
    check: (values) => ({ reason: values.closed === true && (values.reason ?? "") === "" ? "Say why." : undefined }),
  })
  expectTypeOf<CreateInput<typeof tickets>>().not.toHaveProperty("reason")
  const row = { id: 1, subject: "No heat", closed: false, reason: null }
  const schema = formSchemaOf(tickets, FormStage.edit, ["closed", "reason"], { record: row })!
  const refused = await validate(schema, { closed: true, reason: null })
  expect(refused.issues?.map(({ message }) => message)).toEqual(["Say why."])
  expect((await validate(schema, { closed: true, reason: "Paid" })).issues).toBeUndefined()
})
