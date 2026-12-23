import { join, resolve } from "node:path"

import { describe, expect, test } from "vitest"

import { protectedMark } from "../../src/cli/fields/account.ts"
import { FieldsMigration } from "../../src/cli/migrate-fields.ts"

// Spec: a folder with no catalogs or files of its own, so the sources here are the whole project.
const cwd = resolve(import.meta.dirname, "..", "fixtures", "no-such-app")

const header = `import { z } from "zod"
import { belongsTo, defineAction, defineResource, embeds, FieldKind, hasMany, JsonFormat, manyToMany, restService } from "@eskais/app-sdk"
import { defineSettings } from "@eskais/app-sdk/settings"
import { probe } from "./probe"
`

type Migrated = { text: string; notes: string[] }

// Perf: one project for all of them, since reading a project is most of a migration's time.
function migratedAll(sources: readonly string[]): Migrated[] {
  const files = new Map(sources.map((source, index) => [join(cwd, String(index), "app.ts"), `${header}${source}`]))
  const first = new FieldsMigration(cwd, [...files.keys()], files)
  const once = [...files].map(([file, text]) => ({ file, ...first.rewrite(file, text) }))
  const again = new Map(once.map(({ file, source }) => [file, source]))
  const second = new FieldsMigration(cwd, [...again.keys()], again)
  return once.map(({ file, source, notes }) => {
    expect(second.rewrite(file, source).source).toBe(source)
    return {
      text: source.replaceAll(/\s+/gu, " ").replaceAll(/, ([}\])])/gu, " $1"),
      notes: notes.map((note) => note.message),
    }
  })
}

const migrated = (source: string) => migratedAll([source])[0]!

const ordersSource = (value: string, options: string, before = "") =>
  `${before}const order = z.object({ id: z.number(), value: ${value} })
type Order = z.infer<typeof order>
export const orders = defineResource<Order>()({ key: "orders", schema: order, service: restService<Order, number>("/api/orders"), ${options} })
`
const orders = (...parts: Parameters<typeof ordersSource>) => migrated(ordersSource(...parts))

// Spec: every option 0.12's `ColumnDef`, `FieldDef` and `FilterDef` had, which no longer change.
const column = {
  align: true,
  can: true,
  cell: true,
  currency: true,
  editable: true,
  empty: true,
  hidden: true,
  label: true,
  link: true,
  minorUnits: true,
  mobile: true,
  sortable: true,
  tones: true,
  value: true,
  valueLabels: true,
  values: true,
  width: true,
}
const field = {
  altField: true,
  can: true,
  colSpan: true,
  create: true,
  currency: true,
  description: true,
  fields: true,
  hidden: true,
  label: true,
  layout: true,
  minorUnits: true,
  multiple: true,
  only: true,
  options: true,
  placeholder: true,
  readOnly: true,
  render: true,
  resource: true,
  series: true,
  total: true,
  transient: true,
  upload: true,
  validate: true,
  valueLabels: true,
  values: true,
}
const filter = {
  allLabel: true,
  currency: true,
  default: true,
  label: true,
  minorUnits: true,
  options: true,
  resource: true,
  tokens: true,
  values: true,
}

const types: Record<string, string> = {
  text: "z.string()",
  email: "z.email()",
  number: "z.number()",
  flag: "z.boolean()",
  choice: 'z.enum(["open", "done"])',
  tags: "z.array(z.string())",
  group: "z.object({ city: z.string() })",
  lines: "z.array(z.object({ sku: z.string() }))",
  data: "z.union([z.string(), z.number()])",
}

const lists = { columns: Object.keys(column), fields: Object.keys(field), filters: Object.keys(filter) }

// Spec: the options whose value is neither in the definition nor in a mark.
const missing = (names: readonly string[], write: (option: string) => string) => {
  const all = migratedAll(names.map((name) => write(`${name}: probe.${name}Value`)))
  return names.filter((name, index) => {
    const { text, notes } = all[index]!
    return ![text, ...notes].some((said) => said.includes(`probe.${name}Value`))
  })
}

const lines = (options: string, own: string) =>
  `const line = z.object({ sku: z.string() })
const order = z.object({ id: z.number(), lines: z.array(line) })
type Order = z.infer<typeof order>
export const orders = defineResource<Order>()({ key: "orders", schema: order, service: restService<Order, number>("/api/orders"),
  relations: { lines: embeds(z.array(line), { ${own} }) }, ${options} })
`

describe("every option of a list is written or marked", () => {
  for (const [type, schema] of Object.entries(types))
    for (const [list, names] of Object.entries(lists))
      test(`${list} over ${type}`, () => {
        expect(missing(names, (option) => ordersSource(schema, `${list}: [{ key: "value", ${option} }]`))).toEqual([])
      })

  test("beside another list that gives the same option another value", () => {
    const both = Object.keys(field).filter((name) => name in column)
    expect(
      missing(both, (option) =>
        ordersSource(
          "z.string()",
          `columns: [{ key: "value", ${option.replace("probe.", "other.")} }], fields: [{ key: "value", ${option} }]`,
        ),
      ),
    ).toEqual([])
  })

  test("in a column of its own value, a filter of its own and a column through a relation", () => {
    const names = Object.keys(column).filter((name) => name !== "value")
    expect(
      missing(names, (option) =>
        ordersSource("z.string()", `columns: [{ key: "twice", value: (row) => row.value, ${option} }]`),
      ),
    ).toEqual([])
    expect(
      missing(names, (option) => ordersSource("z.string()", `columns: [{ key: "customer.name", ${option} }]`)),
    ).toEqual([])
    expect(
      missing(Object.keys(filter), (option) => ordersSource("z.string()", `filters: [{ key: "mine", ${option} }]`)),
    ).toEqual([])
  })

  test("in a line's fields and columns", () => {
    const inLines = Object.keys(field).filter((name) => name !== "transient")
    expect(
      missing(inLines, (option) => lines(`fields: [{ key: "lines", fields: [{ key: "sku", ${option} }] }]`, "")),
    ).toEqual([])
    expect(
      missing(
        Object.keys(column).filter((name) => name !== "value"),
        (option) => lines("", `columns: [{ key: "sku", ${option} }]`),
      ),
    ).toEqual([])
    expect(missing(["can", "label"], (option) => lines("", option))).toEqual([])
  })

  test("of a relation, and of its rows in the form", () => {
    const customer = `const customer = z.object({ id: z.number(), name: z.string() })
type Customer = z.infer<typeof customer>
export const customers = defineResource<Customer>()({ key: "customers", schema: customer, service: restService<Customer, number>("/api/customers"), title: (row) => row.name })
`
    const makers = { belongsTo: 'key: "value"', manyToMany: 'key: "value"', hasMany: 'foreignKey: "orderId"' }
    for (const [maker, key] of Object.entries(makers))
      expect(
        missing(["create", "denied", "can", "mode"], (option) =>
          ordersSource(
            "z.number()",
            `relations: { customer: ${maker}(() => customers, { ${key}, ${option} }) }`,
            customer,
          ),
        ),
      ).toEqual([])
    const related = 'relations: { notes: hasMany(() => customers, { foreignKey: "orderId" }) }'
    expect(
      missing(Object.keys(field), (option) =>
        ordersSource("z.number()", `${related}, fields: [{ key: "notes", ${option} }]`, customer),
      ),
    ).toEqual([])
    const twice = 'relations: { customer: belongsTo(() => customers, { key: "value" }) }'
    expect(
      missing(Object.keys(column), (option) =>
        ordersSource(
          "z.number()",
          `${twice}, columns: [{ key: "customer" }, { key: "customer.name", ${option} }]`,
          customer,
        ),
      ),
    ).toEqual([])
  })

  test.each(Object.entries(types))("of an action's input and of settings, over %s", (_type, schema) => {
    const input = `z.object({ value: ${schema} })`
    const inAction = (option: string) =>
      `export const send = defineAction({ id: "orders.send", input: ${input}, fields: { value: { ${option} } }, run: async () => {} })\n`
    const inSettings = (option: string) =>
      `export const store = defineSettings({ id: "store", schema: ${input}, fields: { value: { ${option} } }, defaults: {} })\n`
    expect(missing(Object.keys(field), inAction)).toEqual([])
    expect(missing(Object.keys(field), inSettings)).toEqual([])
  })

  test("of the definition itself, its groups and its form", () => {
    const names = ["label", "can", "id", "title", "idempotency", "defaultSort", "form", "audit", "detail", "scope"]
    expect(missing(names, (option) => ordersSource("z.string()", option))).toEqual([])
    expect(
      missing(["label", "description", "can"], (option) =>
        ordersSource("z.string()", `fields: [{ group: "main", fields: [{ key: "value" }], ${option} }]`),
      ),
    ).toEqual([])
    expect(
      missing(["submit", "success", "layout"], (option) => ordersSource("z.string()", `form: { ${option} }`)),
    ).toEqual([])
  })
})

describe("a permission", () => {
  test("goes with an object, as a group of its fields", () => {
    const { text, notes } = orders(
      'z.object({ city: z.string().meta({ title: "Ciudad" }) })',
      `fields: [{ key: "value", can: ({ has }) => has("money") }]`,
    )
    expect(notes).toEqual([])
    expect(text).toContain(
      'value: group({ city: text({ label: "Ciudad" }) }, { required: true, column: false, can: ({ has }) => has("money") || Hidden })',
    )
  })

  test.each([
    ["an expression", '({ has }) => has("a")', '({ has }) => has("a") || Hidden'],
    ["a fallback", "({ user }) => user?.admin ?? false", "({ user }) => (user?.admin ?? false) || Hidden"],
    [
      "a block",
      '({ has }) => { return has("a") }',
      '(context) => (({ has }) => { return has("a") })(context) || Hidden',
    ],
    ["a name", "seesMoney", "(context) => (seesMoney)(context) || Hidden"],
  ])("of a field that is %s leaves the value out where it answered false", (_kind, can, written) => {
    expect(orders("z.string()", `fields: [{ key: "value", can: ${can} }]`).text).toContain(`can: ${written}`)
  })

  test("over a value no field holds is marked, by name and by value", () => {
    const { text, notes } = orders(types.data!, `fields: [{ key: "value", can: ({ has }) => has("money") }]`)
    expect(text).toContain("value: data(")
    expect(notes).toContainEqual(
      `${protectedMark} \`can: ({ has }) => has("money")\` protected this value, and \`data\` has no place for it.`,
    )
  })

  test("of the column and another of the form are asked together", () => {
    const { text, notes } = orders(
      "z.string()",
      `columns: [{ key: "value", can: ({ has }) => has("a") }], fields: [{ key: "value", can: ({ has }) => has("b") }]`,
    )
    expect(notes).toEqual([])
    expect(text).toContain(
      'can: (context) => ((({ has }) => has("a"))(context) && (({ has }) => has("b"))(context)) || Hidden',
    )
  })

  test("in the fields of a related resource's rows is marked as one", () => {
    const { notes } = orders(
      "z.string()",
      `relations: { notes: hasMany(() => other, { foreignKey: "orderId" }) }, fields: [{ key: "notes", fields: [{ key: "text", can: ({ has }) => has("a") }] }]`,
    )
    expect(notes.filter((note) => note.startsWith(protectedMark))).toHaveLength(1)
  })
})

describe("what a schema says of its value", () => {
  test.each([
    ["password", "z.string().meta({ format: JsonFormat.password })", "text({ format: TextFormat.password"],
    ["email", 'z.string().meta({ format: "email" })', "text({ required: true, format: TextFormat.email"],
    ["uri", 'z.string().meta({ format: "uri" })', "format: TextFormat.url"],
    ["date-time", "z.string().meta({ format: JsonFormat.dateTime })", "datetime({"],
    ["date", 'z.string().meta({ format: "date" })', "date({"],
    ["time", 'z.string().meta({ format: "time" })', "time({"],
    ["duration", 'z.string().meta({ format: "duration" })', "duration({"],
    ["uuid", "z.uuid()", "schema: z.uuid()"],
    ["another", 'z.string().meta({ format: "iban" })', 'schema: z.string().meta({ format: "iban" })'],
    ["read-only", "z.string().meta({ readOnly: true })", "readOnly: true"],
    ["trimmed", "z.string().trim()", "value: text() }"],
    ["trimmed and not empty", "z.string().trim().min(1)", "value: text({ required: true })"],
    ["trimmed, up to a length", "z.string().trim().min(2).max(9)", "minLength: 2, maxLength: 9 })"],
    ["trimmed and more", "z.string().trim().toLowerCase()", "schema: z.string().trim().toLowerCase()"],
    [
      "a trimmed password",
      "z.string().trim().meta({ format: JsonFormat.password })",
      "schema: z.string().trim().meta({ format: JsonFormat.password })",
    ],
    ["a list of trimmed texts", "z.array(z.string().trim())", "schema: z.array(z.string().trim())"],
    ["defaulted", 'z.string().default("x")', 'schema: z.string().default("x")'],
    ["at least two", "z.array(z.string()).min(2)", "tags({ required: true, min: 2 })"],
  ])("%s", (_name, schema, expected) => {
    const { text, notes } = orders(schema, `fields: [{ key: "value" }]`)
    expect(notes).toEqual([])
    expect(text).toContain(expected.replace("text({ format: TextFormat.password", "format: TextFormat.password"))
  })

  test("a password only the create's schema has", () => {
    const { text } = orders(
      "z.string()",
      `createSchema: z.object({ value: z.string().meta({ format: JsonFormat.password }) }), fields: [{ key: "value" }]`,
    )
    expect(text).toContain("format: TextFormat.password")
  })
})

describe("what a form accepts", () => {
  const edited = `fields: [{ key: "value" }]`

  test.each([
    ["a list with no minimum may be empty", "z.array(z.string())", "value: tags({ required: true })"],
    ["a list of at least one", "z.array(z.string()).min(1)", "value: tags({ required: true, min: 1 })"],
    ["a list that isn't empty", "z.array(z.string()).nonempty()", "value: tags({ required: true, min: 1 })"],
    [
      "an empty text's own words",
      'z.string().min(1, "Name it").max(9)',
      'text({ required: true, maxLength: 9, validate: (value) => value === "" && "Name it" })',
    ],
  ])("%s", (_name, schema, expected) => {
    const { text, notes } = orders(schema, edited)
    expect(notes).toEqual([])
    expect(text).toContain(expected)
  })

  test("beside a rule of the field's, an empty text's words are to place", () => {
    const { notes } = orders(
      'z.string().min(1, "Name it")',
      `fields: [{ key: "value", validate: (value) => check(value) }]`,
    )
    expect(notes).toEqual([expect.stringContaining('"Name it"')])
  })

  test("a field no save gets is still written in", () => {
    const { text } = orders(
      "z.string()",
      `createSchema: z.object({ value: z.string() }), fields: [{ key: "value" }, { key: "again", transient: true }]`,
    )
    expect(text).toMatch(/again: text\(\{ (?!.*readOnly).*transient: true \}\)/u)
  })

  test("a filter that was a checkbox is one", () => {
    const filters = `filters: [{ key: "value", as: "checkbox" }]`
    expect(orders("z.boolean()", `${filters}, fields: []`).text).toContain(
      "control: FlagControl.checkbox, filter: true",
    )
    expect(orders("z.boolean()", `${filters}, ${edited}`).notes).toEqual([
      expect.stringContaining("its filter was a checkbox and its form a switch"),
    ])
  })
})

describe("what only a history or an export showed", () => {
  test("stays shown there: a value no list names is a field, out of the list and the forms", () => {
    const { text } = orders("z.string()", `columns: [{ key: "id" }], fields: [], audit: { history: source }`)
    expect(text).toContain("value: text({ readOnly: true, column: false })")
    expect(orders("z.string()", `columns: [{ key: "id" }], fields: []`).text).toContain("value: data(z.string())")
  })

  test("an export that names it", () => {
    const { text } = migrated(`const order = z.object({ id: z.number(), value: z.string() })
type Order = z.infer<typeof order>
export const orders = defineResource<Order>()({ key: "orders", schema: order, service: restService<Order, number>("/api/orders"), columns: [{ key: "id" }], fields: [] })
export const all = defineExport(orders, { columns: ["id", { key: "value" }] })
`)
    expect(text).toContain("value: text({ readOnly: true, column: false })")
  })
})

test("a date kept as a text and filtered by a range is a date", () => {
  const { text, notes } = migrated(`const order = z.object({ id: z.number(), createdAt: z.string(), due: z.string() })
type Order = z.infer<typeof order>
export const orders = defineResource<Order>()({ key: "orders", schema: order, service: restService<Order, number>("/api/orders"),
  columns: [{ key: "createdAt" }, { key: "due" }], filters: [{ key: "createdAt", as: "dateRange" }, { key: "due", as: "dateRange" }] })
`)
  expect(notes).toEqual([])
  expect(text).toMatch(/createdAt: datetime\(\{[^}]*filter: true/u)
  expect(text).toMatch(/due: date\(\{[^}]*filter: true/u)
})

test("a summary's figures are fields by their key", () => {
  const { text, notes } = orders(
    "z.string()",
    `summary: { schema: z.object({ pending: z.number(), by: z.object({ lost: z.number() }), amount: z.number() }), line: "x", stats: ["pending", "by.lost", { key: "amount", as: "currency", currency: "EUR", minorUnits: true }] }`,
  )
  expect(notes).toEqual([])
  expect(text).toContain(
    'stats: { pending: number(), "by.lost": number(), amount: money({ units: MoneyUnits.minor, currency: "EUR" }) }',
  )
})
