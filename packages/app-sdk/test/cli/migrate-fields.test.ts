import { join, resolve } from "node:path"

import { describe, expect, test } from "vitest"

import { settleImports } from "../../src/cli/fields/imports.ts"
import { FieldsMigration, todoNotes } from "../../src/cli/migrate-fields.ts"

// Spec: a folder with no catalogs or files of its own, so the sources here are the whole project.
const cwd = resolve(import.meta.dirname, "..", "fixtures", "no-such-app")

function migrated(sources: Record<string, string>) {
  const texts = new Map(Object.entries(sources).map(([file, text]) => [join(cwd, file), text]))
  const migration = new FieldsMigration(cwd, [...texts.keys()], texts)
  const once = [...texts].map(([file, text]) => [file, migration.rewrite(file, text)] as const)
  const again = new Map(once.map(([file, { source }]) => [file, source]))
  const second = new FieldsMigration(cwd, [...again.keys()], again)
  for (const [file, { source, notes }] of once) {
    const repeated = second.rewrite(file, source)
    expect(repeated.source).toBe(source)
    expect(repeated.notes).toEqual(notes)
  }
  return (name: string) => {
    const { source, notes } = once.find(([file]) => file === join(cwd, name))![1]
    return {
      text: source.replaceAll(/\s+/gu, " ").replaceAll(/, ([}\])])/gu, " $1"),
      notes: notes.map((note) => note.message),
    }
  }
}

const header = `import { z } from "zod"
import { belongsTo, ColumnKind, defineApp, defineLocale, defineResource, defineValues, embeds, FieldKind, hasMany, msg, ResourceAction, restService, RowsMode, SortDirection } from "@eskais/app-sdk"
`
const order = `const order = z.object({ id: z.number(), code: z.string().min(1).max(20), total: z.int().min(0), secret: z.string() })
type Order = z.infer<typeof order>
`
const orders = (options: string, before = order) =>
  migrated({
    "orders.ts": `${header}${before}
export const orders = defineResource<Order>()({ key: "orders", schema: order, service: restService<Order, number>("/api/orders"), ${options} })
`,
  })("orders.ts")

describe("a resource", () => {
  test("says each key once: its schema's limits, its column, its filter and its form", () => {
    const { text, notes } = orders(`
      label: { one: "Order", other: "Orders" },
      title: (row) => row.code,
      columns: [{ key: "code", sortable: true }, { key: "total" }],
      fields: [{ key: "code", placeholder: "SO-1" }],
      filters: [{ key: "code" }],`)
    expect(notes).toEqual([])
    expect(text).toContain(
      'defineResource("orders", { one: "Order", other: "Orders", service: restService<Order, number>("/api/orders"), title: (row) => row.code, fields: {',
    )
    expect(text).toContain(
      'code: text({ placeholder: "SO-1", required: true, maxLength: 20, sortable: true, filter: true })',
    )
    expect(text).toContain("total: number({ readOnly: true })")
    expect(text).toContain("secret: data(z.string())")
    expect(text).toContain('from "@/components/ui/fields"')
    expect(text).not.toContain("schema: order")
  })

  test("is named by the field its `id` read, or by the function that made it of several", () => {
    const words = 'label: { one: "Order", other: "Orders" }, title: (row) => row.code, columns: [{ key: "code" }]'
    const coded = `const order = z.object({ code: z.string(), total: z.number() })
type Order = z.infer<typeof order>
`
    const named = orders(`id: (row) => row.code, ${words}`, coded)
    expect(named.notes).toEqual([])
    expect(named.text).toContain('id: "code", service:')
    expect(named.text).not.toContain("id: data(")
    const made = orders(`id: (row) => \`\${row.code}-\${row.total}\`, ${words}`, coded)
    expect(made.notes).toEqual([])
    expect(made.text).toContain("id: (row) => `${row.code}-${row.total}`, service:")
  })

  test("keeps its type and its schema when the backend may leave a value out", () => {
    const { text } = orders(
      "",
      "const order = z.object({ id: z.number(), code: z.string(), note: z.string().optional() })\ntype Order = z.infer<typeof order>\n",
    )
    expect(text).toContain('defineResource<Order>()("orders", {')
    expect(text).toContain("schema: order")
  })

  test("sorts by the field's key, not by the name the server has for it", () => {
    const { text } = orders(`
      columns: [{ key: "code", sortable: "order_code" }],
      defaultSort: [{ field: "order_code", direction: SortDirection.asc }],`)
    expect(text).toContain('sortable: "order_code"')
    expect(text).toContain('defaultSort: [{ field: "code", direction: SortDirection.asc }]')
  })

  test("a sentence after a save gets the values its placeholders name, and says when it can't", () => {
    const words =
      'export const en = defineLocale("en", { messages: { orders: { made: "{code} created", kept: "{who} kept it" } } })\n'
    const { text, notes } = orders(
      'form: { success: { create: msg("orders.made"), edit: msg("orders.kept") } },',
      order + words,
    )
    expect(text).toContain('created: (row) => msg("orders.made", { code: row.code })')
    expect(text).toContain('saved: () => msg("orders.kept")')
    expect(notes).toEqual([expect.stringContaining("give its placeholders their values")])
  })

  test("leaves a definition it can't read as it was, with why", () => {
    const { text, notes } = orders("columns: columnsOf(order),")
    expect(text).toContain('key: "orders", schema: order')
    expect(notes).toEqual([expect.stringContaining("are computed: list them as literals")])
  })
})

describe("who may", () => {
  // Spec: one function answered every verb, so a verb left out of the object would open what was refused.
  test("a rule by verb refuses an export and an import as it did", () => {
    const { text } = orders("can: ({ verb }) => verb === ResourceAction.list || verb === ResourceAction.get,")
    expect(text).toContain("can: { create: false, update: false, remove: false, export: false, import: false }")
  })

  test("each verb keeps what it asked, with its reason", () => {
    const { text } = orders(
      'can: ({ verb, has }) => verb === ResourceAction.list || has("write") || { allowed: false, reason: "Ask Ada." },',
    )
    for (const verb of ["get", "create", "update", "remove", "export", "import"])
      expect(text).toContain(`${verb}: ({ has }) => has("write") || { allowed: false, reason: "Ask Ada." }`)
    expect(text).not.toContain("list: (")
  })

  test("deleted records and a history are asked for where a resource has them", () => {
    const { text } = orders(
      "can: ({ has }) => has('all'), softDelete: 'deletedAt', audit: { history: { list: () => [] } },",
    )
    expect(text).toContain("restore: ({ has }) => has('all')")
    expect(text).toContain("history: ({ has }) => has('all')")
    expect(orders("can: ({ has }) => has('all'),").text).not.toMatch(/restore:|history:/u)
  })

  test("a function the source doesn't split is asked with each verb", () => {
    const { text } = orders("can: ordersCan,")
    expect(text).toContain(
      "const ordersRule = (verb: ResourceAction) => (context: CanContext & { readonly row: Order | undefined }) => ordersCan({ ...context, verb })",
    )
    expect(text).toContain("import: ordersRule(ResourceAction.import)")
  })
})

const withId = (schema: string, options = "", before = "") =>
  orders(
    options,
    `${before}const order = z.object({ id: ${schema}, code: z.string() })
type Order = z.infer<typeof order>
`,
  )

const defined = (source: string) => migrated({ "orders.ts": source })("orders.ts").text

const coded = (options: string) =>
  orders(
    `id: (row) => row.code, ${options}`,
    `const order = z.object({ code: z.string().max(20), slug: z.string(), total: z.number() })
type Order = z.infer<typeof order>
`,
  )

describe("a record's id", () => {
  test.each([
    ["z.number()", "id: number(),"],
    ["z.int().positive()", "id: data(z.int().positive()),"],
    ["z.coerce.number()", "id: data(z.coerce.number()),"],
    ["z.string()", "id: text(),"],
    ["z.uuid()", "id: data(z.uuid()),"],
    ["orderId", "id: text(),"],
    ["z.string().brand()", "id: data(z.string().brand()),"],
    ["z.coerce.string()", "id: data(z.coerce.string()),"],
    ["z.number().optional()", "id: data(z.number().optional()),"],
    ['z.enum(["a", "b"])', 'id: data(z.enum(["a", "b"])),'],
  ])("%s", (schema, written) => {
    const { text, notes } = withId(schema, "", "const orderId = z.string()\n")
    expect(notes).toEqual([])
    expect(text).toContain(written)
  })

  test("a field that names it follows the same rules, written, read, sorted or in no list", () => {
    const written = coded(
      `createSchema: order, updateSchema: order.omit({ code: true }), columns: [{ key: "code", label: "Code" }], fields: [{ key: "code" }],`,
    )
    expect(written.notes).toEqual([])
    expect(written.text).toContain('id: "code"')
    expect(written.text).toContain(
      'code: text({ readOnly: false, label: "Code", maxLength: 20, required: true, only: Stage.create })',
    )
    expect(coded('columns: [{ key: "code" }], fields: [],').text).toContain('code: text({ label: "Code" })')
    expect(
      coded('columns: [{ key: "total" }], fields: [], defaultSort: [{ field: "code", direction: SortDirection.asc }],')
        .text,
    ).toContain("code: text({ sortable: true })")
    expect(coded('columns: [{ key: "total" }], fields: [],').text).toContain("code: data(z.string().max(20))")
  })

  test("a named field that has its schema as data is shortened, and the `id` beside it isn't", () => {
    const { text } = migrated({
      "orders.ts": `import { z } from "zod"
import { data, defineResource, restService } from "@eskais/app-sdk"
export const orders = defineResource("orders", { id: "code", service: restService("/o"), title: () => "", fields: { code: data(z.string()), id: data(z.number()) } })
`,
    })("orders.ts")
    expect(text).toContain("fields: { code: text(), id: data(z.number()) }")
  })

  test("one the source says no type of is a guess", () => {
    const { text, notes } = orders("id: (row) => row.id, columns: [], fields: [],", "const order = probe\n")
    expect(notes).toEqual([expect.stringContaining("`number()` is a guess")])
    expect(text).toContain("fields: { id: number() }")
  })

  test("a type's is of its own type", () => {
    const { text } = orders("", "type Order = { id: string; code: string }\nconst order = probe\n")
    expect(text).toContain("id: text(),")
  })

  test.each([
    ["a column", 'columns: [{ key: "id" }, { key: "code" }], fields: [],', 'id: number({ label: "id" })'],
    ["a named column", 'columns: [{ key: "id", label: "No." }], fields: [],', 'id: number({ label: "No." })'],
    [
      "a field to read",
      'columns: [{ key: "code" }], fields: [{ key: "id", readOnly: true }],',
      "id: number({ column: Column.optional })",
    ],
    ["a filter", 'filters: [{ key: "id" }],', "id: number({ filter: true })"],
    [
      "a named filter",
      'filters: [{ key: "id", label: "No." }],',
      'id: number({ label: "No.", filter: true, column: false })',
    ],
    ["an order", 'defaultSort: [{ field: "id", direction: SortDirection.desc }],', "id: number({ sortable: true })"],
  ])("%s keeps it", (_name, options, written) => {
    const { text, notes } = withId("z.number()", options)
    expect(notes).toEqual([])
    expect(text).toContain(written)
  })

  test("one typed in the form of a create is written", () => {
    const { text, notes } = withId(
      "z.string()",
      `createSchema: order, updateSchema: order.omit({ id: true }), columns: [{ key: "id", label: "Code" }], fields: [{ key: "id" }],`,
    )
    expect(notes).toEqual([])
    expect(text).toContain('id: text({ readOnly: false, label: "Code", required: true, only: Stage.create })')
  })

  test("one a definition of fields has as data is shortened, with the imports it needed", () => {
    expect(
      defined(`import { z } from "zod"
import { data, defineResource, restService } from "@eskais/app-sdk"
import { text } from "@/components/ui/fields"
export const orders = defineResource("orders", { service: restService("/o"), title: (row) => row.code, fields: { id: data(z.number()), code: text({ label: "Code" }) } })
`),
    ).toBe(
      'import { defineResource, restService } from "@eskais/app-sdk" import { number, text } from "@/components/ui/fields" export const orders = defineResource("orders", { service: restService("/o"), title: (row) => row.code, fields: { id: number(), code: text({ label: "Code" }) } }) ',
    )
  })

  test("a definition's other schemas, its lines' ids and an action's stay as they are", () => {
    const source = `import { z } from "zod"
import { data, defineAction, defineResource, restService } from "@eskais/app-sdk"
import { lines } from "@/components/ui/fields"
export const orders = defineResource("orders", { service: restService("/o"), title: () => "", fields: { id: data(z.uuid()), rows: lines({ id: data(z.number()) }) } })
export const send = defineAction({ id: "send", input: { id: data(z.number()) }, run })
`
    expect(defined(source)).toBe(source.replaceAll(/\s+/gu, " "))
  })

  test("a name the file has is imported as the field's", () => {
    const text = defined(`import { z } from "zod"
import { data, defineResource, restService } from "@eskais/app-sdk"
const text = "x"
export const tags = defineResource("tags", { service: restService(text), title: () => "", fields: { id: data(z.string()) } })
`)
    expect(text).toContain("text as textField")
    expect(text).toContain("fields: { id: textField() }")
  })

  test("a line's stays data", () => {
    const { text } = orders(
      "relations: { lines: embeds(z.array(line)) },",
      `const line = z.object({ id: z.number(), sku: z.string() })
const order = z.object({ id: z.number(), code: z.string(), lines: z.array(line) })
type Order = z.infer<typeof order>
`,
    )
    expect(text).toContain("lines: lines({ id: data(z.number()),")
    expect(text).toContain("fields: { id: number(),")
  })
})

const asks = 'can: ({ has }) => has("a")'
const protectedShow = (file: string) =>
  `PERMISSION TO REVIEW: \`show: "name"\` names a field of \`customers\` (${file}) with a \`can\` of its own, \`({ has }) => has("a")\`. 0.12 ignored it here, and now whoever may not see the field reads that it's hidden. Check that you want it, or \`show\` another field.`

const balance = (more: string, options = "") =>
  orders(
    `columns: [{ key: "code" }, { key: "balance", label: "Balance", as: ColumnKind.number, value: (row) => row.total * 2${more} }, { key: "total" }], fields: [],${options}`,
  )

describe("a column with a value of its own", () => {
  test.each([
    ["sorts the loaded page", "", "sortable: true, computed: true"],
    ["sorts the page it said to", ", sortable: true", "sortable: true, computed: true"],
    ["sorts nothing", ", sortable: false", "computed: true"],
    ["sorts on the server", ', sortable: "balance_minor"', 'sortable: "balance_minor", computed: true'],
  ])("is a field where the column was, and %s", (_name, more, written) => {
    const { text, notes } = balance(more)
    expect(notes).toEqual([])
    expect(text).toMatch(/code: text\(.*?\), balance: number\(.*?\), total: number\(/u)
    expect(text).toContain(`balance: number({ label: "Balance", ${written} })`)
    expect(text).toContain("computed: { balance: (row) => row.total * 2 }")
  })

  test("that a list starts sorted by asks for the server's name of it", () => {
    const sort = 'defaultSort: [{ field: "balance", direction: SortDirection.desc }],'
    expect(balance("", sort).notes).toEqual([expect.stringContaining("only the server sorts a whole list")])
    expect(balance(', sortable: "balance"', sort).notes).toEqual([])
  })

  test("under the key of a value the record has takes another", () => {
    const { text, notes } = orders('columns: [{ key: "total", value: (row) => row.total / 100 }], fields: [],')
    expect(notes).toEqual([expect.stringContaining("it's `totalShown` here")])
    expect(text).toContain(" total: number(")
    expect(text).toContain("computed: { totalShown: (row) => row.total / 100 }")
  })

  test("inside an object is one too, and the server sorts it by its path", () => {
    const { text, notes } = orders(
      'columns: [{ key: "address.city", sortable: true }, { key: "address.zip" }], fields: [],',
      `const order = z.object({ id: z.number(), code: z.string(), address: z.object({ city: z.string(), zip: z.string() }) })
type Order = z.infer<typeof order>
`,
    )
    expect(notes).toEqual([])
    expect(text).toMatch(/addressCity: text\(\{ [^}]*sortable: "address\.city", computed: true \}\)/u)
    expect(text).toMatch(/addressZip: text\(\{ (?!sortable)[^}]*computed: true \}\)/u)
    expect(text).toContain("computed: { addressCity: (row) => row.address.city, addressZip: (row) => row.address.zip }")
  })
})

const typedTwice = (field: string, more = "") =>
  migrated({
    "a.ts": `import { z } from "zod"
import { defineAction, FieldKind, matches, msg } from "@eskais/app-sdk"
export const join = defineAction({ id: "join", input: z.object({ password: z.string().min(1), count: z.number()${more} }), fields: { repeat: { label: "Repeat", ${field} } }, run: async () => {} })
`,
  })("a.ts")

const ofLine = (column: string, options = "") =>
  orders(
    `relations: { lines: embeds(z.array(line), { columns: [{ key: "sku" }, { key: "amount", label: "Amount", ${column} }, { key: "units" }] }) },${options}`,
    `const line = z.object({ sku: z.string(), units: z.number(), price: z.number() })
const order = z.object({ id: z.number(), code: z.string(), lines: z.array(line) })
type Order = z.infer<typeof order>
`,
  )

describe("a column of a line under a key it doesn't have", () => {
  test.each([
    ["cell: (line) => line.units * line.price", "number({", /^$/u],
    ["cell: (line) => Math.round(line.units + line.price)", "number({", /^$/u],
    ["value: (line) => line.units", "number({", /^$/u],
    ["cell: (line) => `${line.units} u.`", "text({", /^$/u],
    ["cell: (line) => line.sku", "text({", /^$/u],
    ["cell: (line) => line.units.toFixed(2)", "text({", /^$/u],
    ["cell: (line) => formatUnits(line.units)", "text({", /^$/u],
    ["cell: (line) => rate + line.units", "text({", /^`text` is a guess.*$/u],
    ["cell: amountOf", "text({", /^`text` is a guess.*$/u],
  ])("%s", (column, fn, note) => {
    const { text, notes } = ofLine(`sortable: true, ${column}`)
    expect(notes.join("\n")).toMatch(note)
    expect(text).toContain(`amount: ${fn} label: "Amount", computed: true })`)
    expect(text).toContain(`computed: { amount: ${column.slice(column.indexOf(":") + 2)} }`)
    expect(text).toMatch(/sku: text\(.*amount: .*units: number\(/u)
  })

  test.each([
    ["an element", "(line) => <b>{line.units}</b>", "drew"],
    ["more than the line", "(line, order) => line.units * order.rate", "read more than the line"],
  ])("that's %s is left to write, and nobody edits it", (_name, cell, note) => {
    const { text, notes } = ofLine(`can: ({ has }) => has("a"), cell: ${cell}`)
    expect(notes).toEqual([expect.stringContaining(note)])
    expect(text).toContain('can: ({ has }) => has("a") || Hidden, computed: true')
    expect(text).toContain('computed: { amount: () => "" }')
  })

  test("that's a number left to write is never a made-up one", () => {
    const { text } = ofLine("as: ColumnKind.number, cell: (line) => <b>{line.units}</b>")
    expect(text).toContain("computed: { amount: () => undefined }")
  })

  test("keeps the kind its column said", () => {
    const { text, notes } = ofLine("as: ColumnKind.number, cell: (line) => rate(line)")
    expect(notes).toEqual([])
    expect(text).toContain('amount: number({ label: "Amount", computed: true })')
  })
})

describe("a value typed twice", () => {
  test.each([
    ['transient: true, validate: matches("password")', 'repeat: text({ label: "Repeat", matches: "password" })'],
    [
      'transient: true, validate: matches("password", "Not the same.")',
      'repeat: text({ label: "Repeat", matches: { field: "password", message: "Not the same." } })',
    ],
  ])("%s", (field, written) => {
    const { text, notes } = typedTwice(field)
    expect(notes).toEqual([])
    expect(text).toContain(written)
    expect(text).not.toContain("check:")
    expect(text).not.toMatch(/import \{[^}]*\bmatches\b/u)
  })

  test.each([
    ["one that's sent", 'validate: matches("password")', ", repeat: z.string()"],
    ["another type", 'as: FieldKind.number, transient: true, validate: matches("count")', ""],
    ["a value inside another", 'transient: true, validate: matches("login.password")', ""],
  ])("of %s stays a check", (_name, field, more) => {
    const { text } = typedTwice(field, more)
    expect(text).not.toContain("matches:")
    expect(text).toMatch(/check: \(values\) => \(\{ repeat: matches\("[\w.]+"\)\(values\.repeat, values\) \}\)/u)
  })
})

describe("relations", () => {
  const customers = `const customer = z.object({ id: z.number(), name: z.string() })
export const customers = defineResource<z.infer<typeof customer>>()({ key: "customers", schema: customer, service: restService<z.infer<typeof customer>, number>("/api/customers"), title: (row) => row.name })
const order = z.object({ id: z.number(), code: z.string(), customerId: z.number() })
type Order = z.infer<typeof order>
`

  test("a related record shows the field its column read", () => {
    const { text, notes } = orders(
      'relations: { customer: belongsTo(() => customers, { key: "customerId" }) }, columns: [{ key: "customer.name" }],',
      customers,
    )
    expect(notes).toEqual([])
    expect(text).toContain('customerId: relation(() => customers, { required: true, show: "name", load: true')
  })

  test("what a relation or its rows no longer say is listed", () => {
    const { text, notes } = orders(
      `relations: {
        customer: belongsTo(() => customers, { key: "customerId", ...(live ? {} : { snapshot: ["name"] }) }),
        notes: hasMany("notes", { foreignKey: "orderId", mode: RowsMode.inline }),
      },
      fields: [{ key: "customer" }, { key: "notes", fields: [{ key: "text", label: "Said" }] }],`,
      customers,
    )
    expect(text).toContain("relation(() => customers")
    expect(text).toContain('related: { notes: hasMany("notes"')
    expect(notes).toEqual([
      expect.stringContaining("edited with the fields of their own resource"),
      expect.stringContaining('label: "Said"'),
    ])
  })

  const reached = `const country = z.object({ id: z.number(), name: z.string() })
export const countries = defineResource<z.infer<typeof country>>()({ key: "countries", schema: country, service: restService("/api/countries"), title: (row) => row.name })
const customer = z.object({ id: z.number(), name: z.string(), email: z.email(), countryId: z.number() })
export const customers = defineResource<z.infer<typeof customer>>()({ key: "customers", schema: customer, service: restService("/api/customers"), title: (row) => row.name, relations: { country: belongsTo(() => countries, { key: "countryId" }) } })
`
  const byId = `${reached}const order = z.object({ id: z.number(), code: z.string(), customerId: z.number(), customer: z.object({ id: z.number(), name: z.string() }).optional() })
type Order = z.infer<typeof order>
`
  const customerOf = 'relations: { customer: belongsTo(() => customers, { key: "customerId", snapshot: ["name"] }) }'

  test("more of a related record are its relation's columns, and the row's copy needs no field", () => {
    const { text, notes } = orders(
      `${customerOf}, columns: [{ key: "customer.country.name" }, { key: "customer.email" }, { key: "customer.name" }],`,
      byId,
    )
    expect(notes).toEqual([])
    expect(text).toContain(
      'customerId: relation(() => customers, { required: true, show: "name", load: true, columns: ["country.name", "email"] })',
    )
    expect(text).not.toMatch(/\bcustomer: (?!z\.)/u)
  })

  test("only a deeper value of it leaves its own column out", () => {
    const { text, notes } = orders(`${customerOf}, columns: [{ key: "customer.country.name" }],`, byId)
    expect(notes).toEqual([])
    expect(text).toContain('show: "name", load: true, columns: ["country.name"], column: false')
  })

  test("a column of it says itself there no more, so what it said is listed", () => {
    const { notes } = orders(
      `${customerOf}, columns: [{ key: "customer" }, { key: "customer.email", label: "Mail", can: ({ has }) => has("a") }],`,
      byId,
    )
    expect(notes).toEqual([
      'PERMISSION TO REVIEW: `can: ({ has }) => has("a")` protected the column `customer.email`: write `can: ({ has }) => has("a") || Hidden` in the field `email` of `customers` (orders.ts), and every relation that shows it follows it.',
      expect.stringContaining('label: "Mail"'),
    ])
  })

  test("the permission of the one it shows is the relation's own", () => {
    const { text, notes } = orders(
      `${customerOf}, columns: [{ key: "customer.name", can: ({ has }) => has("a") }, { key: "customer.email" }],`,
      byId,
    )
    expect(notes).toEqual([])
    expect(text).toContain('show: "name", load: true, columns: ["email"], can: ({ has }) => has("a") || Hidden')
  })

  test.each([
    ["a column", `columns: [{ key: "name", ${asks} }],`],
    ["a column and its form field", `columns: [{ key: "name", ${asks} }], fields: [{ key: "name", ${asks} }],`],
  ])("one that shows %s with a permission is listed, and converted the same", (_name, protect) => {
    const before = byId.replace('key: "customers",', `key: "customers", ${protect}`)
    const { text, notes } = orders(`${customerOf}, columns: [{ key: "customer" }],`, before)
    expect(notes).toEqual([protectedShow("orders.ts")])
    expect(text).toContain('customerId: relation(() => customers, { required: true, show: "name", load: true })')
  })

  test("so is one of a line, of an action, and of a definition that has its fields", () => {
    const { notes } = migrated({
      "orders.ts": `${header.replace("defineApp", "defineAction, defineApp")}import { number, text } from "@/components/ui/fields"
export const customers = defineResource<Customer>()("customers", { service: restService("/c"), title: (row) => row.name, fields: { id: number(), name: text({ label: "Name", ${asks} }) } })
const line = z.object({ customerId: z.number() })
const order = z.object({ id: z.number(), code: z.string(), lines: z.array(line) })
export const orders = defineResource<z.infer<typeof order>>()({ key: "orders", schema: order, service: restService("/o"), relations: { lines: embeds(z.array(line)) }, fields: [{ key: "lines", fields: [{ key: "customerId", resource: () => customers }] }] })
export const move = defineAction({ id: "move", input: line, fields: { customerId: { resource: () => customers } }, run: async () => {} })
`,
    })("orders.ts")
    expect(notes).toEqual([
      protectedShow("orders.ts"),
      expect.stringContaining("its form picked one of"),
      protectedShow("orders.ts"),
    ])
  })

  test("the permission of a deeper one goes in the record that has the value", () => {
    const { text, notes } = orders(
      `${customerOf}, columns: [{ key: "customer" }, { key: "customer.country.name", can: ({ row }) => row.open }],`,
      byId,
    )
    expect(notes).toEqual([
      expect.stringMatching(
        /in the field `name` of `countries` \(orders\.ts\).*Its `row` is the related record there\.$/u,
      ),
    ])
    expect(text).not.toMatch(/import \{[^}]*\bHidden\b/u)
  })

  test("the permission of a record the row carries names the file of its definition", () => {
    const { notes } = migrated({
      "customers.ts": `${header}${reached}`,
      "orders.ts": `${header}const order = z.object({ id: z.number(), code: z.string(), customer: z.object({ id: z.number(), name: z.string() }) })
export const orders = defineResource<z.infer<typeof order>>()({ key: "orders", schema: order, service: restService("/api/orders"), columns: [{ key: "customer.name" }, { key: "customer.email", can: seesMail }] })
`,
    })("orders.ts")
    expect(notes).toEqual([
      expect.stringContaining(
        "write `can: (context) => (seesMail)(context) || Hidden` in the field `email` of `customers` (customers.ts)",
      ),
    ])
  })

  test("a record the row carries takes more columns too", () => {
    const { text, notes } = orders(
      'columns: [{ key: "customer.name" }, { key: "customer.email" }, { key: "customer.country.name" }],',
      `${reached}const order = z.object({ id: z.number(), code: z.string(), customer: z.object({ id: z.number(), name: z.string() }) })
type Order = z.infer<typeof order>
`,
    )
    expect(notes).toEqual([])
    expect(text).toContain('show: "name", columns: ["email", "country.name"]')
  })

  test("the fields of its rows in the form are the relation's, over what their resource said of each", () => {
    const { text, notes } = migrated({
      "orders.ts": `${header}const note = z.object({ id: z.number(), orderId: z.number(), text: z.string(), by: z.string(), at: z.string() })
export const notes = defineResource<z.infer<typeof note>>()({ key: "notes", schema: note, service: restService("/api/notes"), fields: [{ key: "text", placeholder: "Say it" }, { key: "by" }] })
${order}export const orders = defineResource<Order>()({ key: "orders", schema: order, service: restService<Order, number>("/api/orders"),
  relations: { notes: hasMany("notes", { foreignKey: "orderId", mode: RowsMode.inline }) },
  fields: [{ key: "code" }, { key: "notes", label: "Remarks", fields: [{ key: "text", label: "Said", hidden: (values) => values.by === "" }, { key: "by", readOnly: true }] }] })
`,
    })("orders.ts")
    expect(notes).toEqual([])
    expect(text).toContain(
      'notes: hasMany("notes", { foreignKey: "orderId", mode: RowsMode.inline, label: "Remarks", fields: { text: text({ label: "Said", placeholder: "Say it" }), by: text() }, hidden: { text: (values) => values.by === "" }, locked: { by: () => true } })',
    )
  })
})

describe("the rules of a line's fields", () => {
  test("a record a line picked stays, with the relation that takes its place", () => {
    const { text, notes } = orders(
      `relations: { lines: embeds(z.array(line)) }, fields: [{ key: "lines", fields: [{ key: "productId", resource: () => products }] }],`,
      `const product = z.object({ id: z.number(), title: z.string() })
const products = defineResource<z.infer<typeof product>>()({ key: "products", schema: product, service: restService("/api/products"), title: (row) => row.title })
const line = z.object({ productId: z.number() })
const order = z.object({ id: z.number(), code: z.string(), lines: z.array(line) })
type Order = z.infer<typeof order>
`,
    )
    expect(text).toContain('const products = defineResource("products"')
    expect(notes).toEqual([
      expect.stringContaining('`product: relation(() => products, { show: "title", input: "productId" })`'),
    ])
  })

  const lined = `const line = z.object({ sku: z.string(), price: z.number() })
const order = z.object({ id: z.number(), code: z.string(), lines: z.array(line) })
type Order = z.infer<typeof order>
`
  const withRule = (rule: string) =>
    orders(
      `relations: { lines: embeds(z.array(line)) }, fields: [{ key: "lines", fields: [{ key: "price", ${rule} }] }],`,
      lined,
    )

  test.each([
    ["hidden: (line) => line.sku === ''", "hidden: { price: (line) => line.sku === '' }"],
    ["readOnly: true", "locked: { price: () => true }"],
    ["readOnly: () => locked", "locked: { price: () => locked }"],
    ["readOnly: (_row, { values }) => values.sku === ''", "locked: { price: (values) => values.sku === '' }"],
  ])("%s", (said, written) => {
    const { text, notes } = withRule(said)
    expect(notes).toEqual([])
    expect(text).toContain("price: number({ required: true }) }, { ")
    expect(text).toContain(written)
  })

  test.each([
    [
      "hidden: (line, { row, session }) => row?.paid === true && session !== undefined",
      "hidden: { price: (line, { record: row, session }) => row?.paid === true && session !== undefined }",
    ],
    [
      "readOnly: (order, { values: line }) => order?.paid === true && line.sku === ''",
      "locked: { price: (line, { record: order }) => order?.paid === true && line.sku === '' }",
    ],
    [
      "readOnly: isPaid",
      "locked: { price: (values, { record, session }) => (isPaid)(record, { row: record, values, session }) }",
    ],
  ])("%s gets a record it never had, so it's to look at", (said, written) => {
    const { text, notes } = withRule(said)
    expect(notes).toEqual([expect.stringContaining("it gets the record now, and can start to apply")])
    expect(text).toMatch(/\/\/ REVIEW\(app-sdk migrate\): [^/]*apply\. price: number/u)
    expect(text).toContain(written)
  })

  test("one kept elsewhere is called with what it takes", () => {
    const { text } = orders(
      `relations: { lines: embeds(z.array(line)) }, fields: [{ key: "code", readOnly: isPaid }, { key: "lines", fields: [{ key: "price", readOnly: isPaid }] }],`,
      `${lined}const isPaid = (row: unknown) => row !== undefined\n`,
    )
    expect(text).toContain("locked: { price: (values, { record, session }) => (isPaid)(record) }")
    expect(text).toContain("locked: { code: (_values, { row, session }) => (isPaid)(row) }")
  })

  test("one kept elsewhere that takes no record has nothing to look at", () => {
    const { notes } = orders(
      `relations: { lines: embeds(z.array(line)) }, fields: [{ key: "lines", fields: [{ key: "price", hidden: isFree }] }],`,
      `${lined}const isFree = (values: { price?: number }) => values.price === 0\n`,
    )
    expect(notes).toEqual([])
  })

  test("one that asked whether there was a record is to look at", () => {
    const { text, notes } = withRule("readOnly: (row) => row !== undefined")
    expect(text).toContain("locked: { price: (_values, { record: row }) => row !== undefined }")
    expect(notes).toEqual([expect.stringContaining("`record` is always there")])
  })
})

const invoiced = (key: string) => `const invoice = z.object({ id: z.number(), code: z.string(), currency: z.string() })
export const invoices = defineResource<z.infer<typeof invoice>>()({ key: "invoices", schema: invoice, service: restService("/api/invoices"), title: (row) => row.code })
const order = z.object({ id: z.number(), code: z.string(), total: z.int(), ${key}: z.number() })
type Order = z.infer<typeof order>
`

const totalOf = (key: string) =>
  orders(
    `relations: { invoice: belongsTo(() => invoices, { key: "${key}" }) }, columns: [{ key: "total", minorUnits: true, currency: (row) => row.invoice?.currency }],`,
    invoiced(key),
  )

const appNotes = (options: string) =>
  orders(options, `${order}export const app = defineApp({ resources: [] })\n`).notes.join()

const shown = (view: string, app = "defineApp({ locales: [en] })", kept = "minorUnits: true") => {
  const { text, notes } = migrated({
    "app.ts": `import { defineApp, defineLocale, format } from "@eskais/app-sdk"
const en = defineLocale("en", { currency: "EUR" })
export const app = ${app}
export const total = (cents: number) => format(en).currency(cents, "EUR", { ${kept} })
`,
    "view.tsx": `import { format, type Formatter } from "@eskais/app-sdk"
import { useFormat } from "@eskais/app-sdk/react"
${view}`,
  })("view.tsx")
  return { text: text.slice(text.indexOf("app-sdk/react") + 15), notes }
}

describe("money", () => {
  test("the app's mark says the units its amounts were kept in, and an app without amounts gets none", () => {
    expect(appNotes('columns: [{ key: "total", as: ColumnKind.currency }],')).toContain("MoneyUnits.major")
    expect(appNotes('columns: [{ key: "total", as: ColumnKind.currency, minorUnits: true }],')).toContain(
      "MoneyUnits.minor",
    )
    expect(appNotes('columns: [{ key: "total" }],')).toBe("")
  })

  const priced = 'columns: [{ key: "total", as: ColumnKind.currency, minorUnits: true }],'

  test("is said once in the app, with the currency its locale had", () => {
    const { text, notes } = orders(
      priced,
      `${order}const en = defineLocale("en", { currency: "EUR" })\nexport const app = defineApp({ locales: [en] })\n`,
    )
    expect(notes).toEqual([])
    expect(text).toContain('defineApp({ money: { currency: "EUR", units: MoneyUnits.minor }, locales: [en] })')
    expect(text).toContain('defineLocale("en", { })')
    expect(text).toMatch(/total: money\(\{(?!.*units:.*secret)/u)
  })

  test.each(['{ currency: "EUR", messages: {} }', '{ messages: {}, currency: "EUR" }'])(
    "a language's currency with no app to take it is listed: %s",
    (locale) => {
      const { text, notes } = migrated({
        "locale.ts": `import { defineLocale } from "@eskais/app-sdk"\nexport const en = defineLocale("en", ${locale})\n`,
      })("locale.ts")
      expect(notes).toEqual([expect.stringContaining('`defineApp({ money: { currency: "EUR", units } })`')])
      expect(text.replaceAll(/\/\/.*?`\. /gu, "")).toBe(
        'import { defineLocale } from "@eskais/app-sdk" export const en = defineLocale("en", { messages: {} }) ',
      )
    },
  )

  test.each([
    ["const fmt = useFormat()\nfmt.currency(row.total / 100)", "const fmt = useFormat() fmt.currency(row.total)"],
    ["useFormat().currency((a + b) / 100)", "useFormat().currency((a + b))"],
    ["useFormat().currency(euros)", "useFormat().currency(euros, { minorUnits: false })"],
    ["format(en).currency(a + b / 100, code)", "format(en).currency(a + b / 100, code, { minorUnits: false })"],
    [
      "const { currency: say } = useFormat()\nsay(1, code, { maximumFractionDigits: 0 })",
      "const { currency: say } = useFormat() say(1, code, { minorUnits: false, maximumFractionDigits: 0 })",
    ],
    [
      "(fmt: Formatter) => fmt.currency(1, code, more)",
      "(fmt: Formatter) => fmt.currency(1, code, { minorUnits: false, ...more })",
    ],
  ])("an amount given in whole units keeps what it says in an app of cents: %s", (before, after) => {
    const { text, notes } = shown(before)
    expect(text.trim()).toBe(after)
    expect(notes).toEqual([])
  })

  test("an amount that says its units, or in an app that keeps whole units or says its money already, stays", () => {
    const said = "useFormat().currency(row.total, row.currency, { minorUnits: true })"
    expect(shown(said).text.trim()).toBe(said)
    const whole = "useFormat().currency(row.total)"
    expect(shown(whole, undefined, "maximumFractionDigits: 0").text.trim()).toBe(whole)
    const declared = 'defineApp({ money: { currency: "EUR", units: MoneyUnits.minor }, locales: [en] })'
    expect(shown(whole, declared).text.trim()).toBe(whole)
  })

  test("an `undefined` written to reach the options goes, since it's a currency the record doesn't say now", () => {
    expect(shown("useFormat().currency(row.total, undefined, { minorUnits: true })").text.trim()).toBe(
      "useFormat().currency(row.total)",
    )
    const rounded = "useFormat().currency(row.total, undefined, { maximumFractionDigits: 0 })"
    expect(shown(rounded, undefined, "maximumFractionDigits: 0").text.trim()).toBe(
      "useFormat().currency(row.total, { maximumFractionDigits: 0 })",
    )
  })

  test("keeps the division where nobody says the app's money yet, so a second run reads it the same", () => {
    const { text } = migrated({
      "app.ts": `import { defineApp, format } from "@eskais/app-sdk"
export const app = defineApp({ resources: [] })
export const total = (cents: number) => format("en").currency(cents, "EUR", { minorUnits: true })
export const half = (cents: number) => format("en").currency(cents / 100, "EUR")
`,
    })("app.ts")
    expect(text).toContain('.currency(cents / 100, "EUR", { minorUnits: false })')
  })

  test("an amount whose formatter comes from elsewhere is one to look at", () => {
    const { text, notes } = shown("export const Total = ({ fmt }) => fmt.currency(1)")
    expect(text).toMatch(/fmt\.currency\(\/\* REVIEW\(app-sdk migrate\): .* \*\/ 1\)/u)
    expect(notes).toEqual([expect.stringContaining("reads the amount in the app's units now")])
  })

  test("is said by the field where no app says it, and a currency nobody gave is listed", () => {
    const { text, notes } = orders(priced)
    expect(text).toContain("units: MoneyUnits.minor")
    expect(notes).toEqual([expect.stringContaining("give it one here")])
  })

  test("a line's reads the currency of its record", () => {
    const { text, notes } = orders(
      `relations: { lines: embeds(z.array(line)) },
      fields: [{ key: "lines", fields: [{ key: "price", minorUnits: true, currency: (_line, record) => String(record.currency) }] }],`,
      `const line = z.object({ sku: z.string(), price: z.int() })
const order = z.object({ id: z.number(), code: z.string(), currency: z.string(), lines: z.array(line) })
type Order = z.infer<typeof order>
`,
    )
    expect(notes).toEqual([])
    expect(text).toContain('price: money({ required: true, units: MoneyUnits.minor, currencyField: "currency" })')
    expect(text).toMatch(/lines: lines(?:Field)?\(/u)
  })

  test("reads the currency of another record by its path, with the name it has there", () => {
    expect(totalOf("invoiceId").notes).toEqual([])
    expect(totalOf("invoiceId").text).toContain('currencyField: "invoice.currency"')
    expect(totalOf("billedIn").text).toContain('currencyField: "billedIn_record.currency"')
  })
})

describe("actions and settings", () => {
  const from = `import { defineAction, FieldKind, matches } from "@eskais/app-sdk"
import { defineSettings } from "@eskais/app-sdk/settings"
import { z } from "zod"
`

  test("an action's input is an object of fields, without the types they give now", () => {
    const { text, notes } = migrated({
      "invite.ts": `${from}const input = z.object({ email: z.email(), password: z.string().min(8) })
export const invite = defineAction<z.infer<typeof input>>({
  id: "team.invite", input,
  fields: { password: { as: FieldKind.password } },
  run: (values) => api.invite(values),
})
`,
    })("invite.ts")
    expect(notes).toEqual([])
    expect(text).toContain("defineAction({ id:")
    expect(text).toContain(
      "input: { email: text({ required: true, format: TextFormat.email }), password: text({ required: true, format: TextFormat.password, minLength: 8 }) }",
    )
    expect(text).not.toContain("fields:")
  })

  test("a choice takes the resource's label beside the options it has", () => {
    const { text, notes } = migrated({
      "members.ts": `import { defineAction, defineResource, defineValues, restService } from "@eskais/app-sdk"
import { z } from "zod"
const roles = defineValues({ owner: "Owner", member: "Member" })
const member = z.object({ id: z.number(), role: z.enum(["owner", "member"]) })
export const members = defineResource<z.infer<typeof member>>()({
  key: "members", schema: member, service: restService("/api/members"),
  columns: [{ key: "role", label: "Role", values: roles }],
})
export const promote = defineAction(members, {
  id: "members.promote",
  input: z.object({ role: z.enum(["owner", "member"]) }),
  fields: { role: { values: roles } },
  run: (input) => api.promote(input),
})
`,
    })("members.ts")
    expect(notes).toEqual([])
    expect(text).toContain('input: { role: choice(roles, { label: "Role", required: true }) }')
  })

  test("settings take their fields, a text that may be empty among them", () => {
    const { text, notes } = migrated({
      "store.ts": `${from}const schema = z.object({ rows: z.number().int().min(5).max(50), email: z.email().or(z.literal("")) })
export const store = defineSettings({ id: "store", schema, defaults: { rows: 25, email: "" } })
`,
    })("store.ts")
    expect(notes).toEqual([])
    expect(text).toContain(
      'fields: { rows: number({ required: true, integer: true, min: 5, max: 50 }), email: text({ schema: z.email().or(z.literal("")) }) }',
    )
    expect(text).toContain('defaults: { rows: 25, email: "" }')
  })
})

describe("values", () => {
  test("say each value with its words and its tone", () => {
    const { text } = migrated({
      "status.ts": `import { defineValues } from "@eskais/app-sdk"
export const Status = { open: "open", done: "done" } as const
export const status = defineValues(Status, { labels: { open: "Open" }, tones: { done: "success" } })
`,
    })("status.ts")
    expect(text).toContain('defineValues({ open: "Open", done: { label: "Done", tone: "success" } })')
    expect(text).toContain("export const Status")
  })

  test("beside a definition in the new form, a word that is its value stays", () => {
    const source = `import { data, defineResource, defineValues, restService } from "@eskais/app-sdk"
export const size = defineValues({ small: "small" })
export const boxes = defineResource("boxes", { one: "Box", other: "Boxes", service: restService("/b"), title: (row) => String(row.id), fields: { id: data(id) } })
`
    expect(migrated({ "boxes.ts": source })("boxes.ts").text).toContain('defineValues({ small: "small" })')
  })
})

test("says when a file imports the registry's fields and the project hasn't added them", () => {
  const migration = new FieldsMigration(cwd, [])
  expect(migration.lacksKit(join(cwd, "a.ts"), 'import { text } from "@/components/ui/fields"')).toBe(true)
  expect(migration.lacksKit(join(cwd, "a.ts"), 'import { textField } from "@eskais/app-sdk"')).toBe(false)
})

const toned = (tone: string) => `columns: [{ key: "state", tones: { done: "${tone}" } }],`

const terms = (words: string, options: string, declared = 'const Terms = { 14: "14", 30: "30" } as const') =>
  migrated({
    "words.ts": `import { defineLocale } from "@eskais/app-sdk"\n${words}`,
    "a.ts": `import { defineValues, defineAction, msg } from "@eskais/app-sdk"\nimport { z } from "zod"\nimport { addWords } from "./words"\naddWords({ company: { term: "Payment terms", saved: "Saved", terms: { 14: "14 days", 30: "30 days" } } })\n${declared}\nexport const terms = defineValues(Terms, { ${options} })\nexport const save = defineAction({ id: "save", label: "Save", input: z.object({ days: z.enum(Terms) }), fields: { days: { label: msg("company.term"), values: terms } }, success: () => msg("company.saved"), run: (input) => input })\n`,
  })("a.ts")
const adder = 'export function addWords(messages: object) {\n  screens.push(defineLocale("en", { messages }))\n}\n'

describe("what a person would write", () => {
  const sdk = `import { defineAction, defineResource, defineValues, FieldKind, ResourceAction, restService } from "@eskais/app-sdk"
import { z } from "zod"
`
  const tickets = (schema: string, options = "", before = "") =>
    migrated({
      "tickets.ts": `${sdk}${before}const ticket = z.object({ id: z.number(), ${schema} })
export const tickets = defineResource<z.infer<typeof ticket>>()({ key: "support-tickets", schema: ticket, service: restService("/t"), title: (row) => String(row.id), createSchema: ticket.omit({ id: true }), ${options} })
`,
    })("tickets.ts").text

  const named = (key: string) =>
    /one: "(.*?)"/u.exec(
      migrated({
        "a.ts": `${sdk}export const a = defineResource<{ id: number }>()({ key: "${key}", service: restService("/a"), title: () => "" })\n`,
      })("a.ts").text,
    )?.[1]

  test("a value that may be null isn't required, which would refuse the null", () => {
    expect(tickets("owner: z.number().nullable()")).toContain("owner: number({ nullable: true })")
  })

  test("without words, a resource is named by its key as words, one and several", () => {
    expect(tickets("owner: z.number()")).toContain('one: "Support ticket", other: "Support tickets"')
    expect(
      ["categories", "movies", "boxes", "addresses", "invoices", "news", "status", "series", "staff"].map(named),
    ).toEqual(["Category", "Movie", "Box", "Address", "Invoice", "News", "Status", "Series", "Staff"])
  })

  test("a rule its verbs can't be read from is written once, above the definition", () => {
    const text = tickets("owner: z.number()", "can: ({ verb, has }) => has(permissionOf(verb)),")
    expect(text).toContain(
      "const ticketsCan = (verb: ResourceAction) => ({ has }: CanContext & { readonly row: z.infer<typeof ticket> | undefined }): CanAnswer => has(permissionOf(verb)) export const tickets",
    )
    expect(text).toContain("list: ticketsCan(ResourceAction.list), get: ticketsCan(ResourceAction.get)")
    expect(text.match(/permissionOf/gu)).toHaveLength(1)
  })

  test("a rule that doesn't read its verb is each verb's", () => {
    const text = tickets("owner: z.number()", "can: ({ row, has }) => { log(row); return has('all') },")
    expect(text).toContain("CanAnswer => { log(row); return has('all') }")
    expect(text).toContain("list: ticketsCan, get: ticketsCan")
  })

  test("a rule that hangs on a condition is written once too", () => {
    const text = tickets("owner: z.number()", "...(strict ? { can: ({ verb }) => rules?.(verb) } : {}),")
    expect(text).toContain("=> (): CanAnswer => rules?.(verb)")
    // Spec: outside the condition, `rules` may be undefined.
    const tested = tickets("owner: z.number()", "...(rules ? { can: ({ verb }) => rules(verb) } : {}),")
    expect(tested).toContain(
      "list: (context) => (({ verb }) => rules(verb))({ ...context, verb: ResourceAction.list })",
    )
    expect(text).toContain("...(strict ? { can: { list: ticketsCan(ResourceAction.list)")
  })

  test.each([
    [
      "no text to open with keeps asking for one, and says an empty one passed",
      "",
      "text({ required: true })",
      ["out"],
    ],
    ["one to open with takes it empty, as it did", 'defaults: { reason: "" },', "text()", []],
    ["one from the row does too", "defaults: (row) => (row ? { reason: row.reason } : {}),", "text()", []],
    ["defaults this can't read takes it empty, and says so", "defaults: (row) => valuesOf(row),", "text()", ["may be"]],
  ])("an action's plain text with %s", (_name, defaults, written, said) => {
    const { text, notes } = migrated({
      "a.ts": `${sdk}export const refund = defineAction({ id: "refund", label: "Refund", input: z.object({ reason: z.string(), note: z.string().optional(), code: z.string().min(1) }), ${defaults} run: (input) => api.refund(input) })\n`,
    })("a.ts")
    expect(text).toContain(`reason: ${written}, note: text(), code: text({ required: true })`)
    expect(notes).toEqual(said.map((part): unknown => expect.stringContaining(part)))
  })

  test("reads the words a helper of the app's adds, with numbers for keys", () => {
    const { text, notes } = terms(adder, 'messages: "company.terms"')
    expect(notes).toEqual([])
    expect(text).toContain('defineValues({ "14": "14 days", "30": "30 days" })')
    expect(text).toContain('choice(terms, { label: "Payment terms", required: true })')
  })

  test("says it when it finds none of the words, rather than showing the values", () => {
    const { notes } = terms("export const addWords = (words: object) => send(words)\n", 'messages: "company.terms"')
    expect(notes).toEqual([
      expect.stringContaining('its words were in a catalog this can\'t read, under "company.terms"'),
    ])
  })

  test("says it when the labels are computed", () => {
    const { notes } = terms(adder, "labels: labelsOf(Terms)")
    expect(notes).toEqual([expect.stringContaining("are computed")])
  })

  test("reads an enum as it does a constant object", () => {
    const { text, notes } = terms(
      adder,
      'labels: { [Terms.short]: "14 days", [Terms.long]: "30 days" }',
      'enum Terms { short = "14", long = "30" }',
    )
    expect(notes).toEqual([])
    expect(text).toContain('defineValues({ "14": "14 days", "30": "30 days" })')
  })

  test("a hidden amount that only its check reads moves there, its units with it", () => {
    const { text, notes } = migrated({
      "a.ts": `${sdk}export const refund = defineAction(invoices, { id: "invoices.refund", label: "Refund", input: z.object({ amount: z.number() }),
  fields: { amount: { validate: (value, values) => (value > values.total ? "Too much" : undefined) }, total: { transient: true, hidden: true, minorUnits: true } },
  defaults: (row) => ({ amount: row.total, total: row.total }), run: (row, input) => api.refund(row.id, input) })\n`,
    })("a.ts")
    expect(notes).toEqual([])
    expect(text).toContain(
      'check: (values, { row }) => ({ amount: (values.amount > row.total ? "Too much" : undefined) })',
    )
  })

  test("a choice takes the values the file has already, and not others with other tones", () => {
    const states = `const State = { open: "open", done: "done" } as const
export const states = defineValues(State, { tones: { done: "success" } })
`
    expect(tickets("state: z.enum(State)", toned("success"), states)).toContain("state: choice(states, {")
    expect(tickets("state: z.enum(State)", toned("info"), states)).toContain(
      'state: choice(defineValues({ open: "Open", done: { label: "Done", tone: "info" } })',
    )
  })

  test("money keeps the step of its amounts", () => {
    expect(
      tickets("total: z.int().multipleOf(500)", 'columns: [{ key: "total", minorUnits: true, currency: "EUR" }],'),
    ).toMatch(/total: money\(\{[^}]*step: 500/u)
  })

  test("a schema declared inside a function goes when nothing uses it", () => {
    const { text } = migrated({
      "a.ts": `${sdk}export function setup() {
  const refundInput = z.object({ reason: z.string() })
  return defineAction({ id: "refund", label: "Refund", input: refundInput, run: (values) => api.refund(values) })
}
`,
    })("a.ts")
    expect(text).not.toContain("z.")
    expect(text).not.toContain('"zod"')
  })
})

describe("the file around a definition", () => {
  test("imports the fields before its own files", () => {
    const { text } = migrated({
      "orders.ts": `${header}import { probe } from "./probe"
${order}export const orders = defineResource<Order>()({ key: "orders", schema: order, service: probe(), columns: [{ key: "code" }] })
`,
    })("orders.ts")
    expect(text).toMatch(
      /from "@eskais\/app-sdk" import \{[^}]*\} from "@\/components\/ui\/fields" import \{ probe \}/u,
    )
  })

  test("imports a package before a file's own, when it imported no other", () => {
    const before = '// Orders.\nimport { a } from "./a"\nimport { b } from "../b"\n\na(b)\n'
    expect(settleImports(before.replace("a(b)", "a(b, z)"), before, [{ name: "z", from: "zod" }])).toBe(
      '// Orders.\nimport { z } from "zod"\nimport { a } from "./a"\nimport { b } from "../b"\n\na(b, z)\n',
    )
  })

  test("takes the words of its own app, where a package has several", () => {
    const settings = `import { defineApp, defineLocale } from "@eskais/app-sdk"
import { defineSettings } from "@eskais/app-sdk/settings"
import { z } from "zod"
`
    const { text } = migrated({
      "demo/app.ts": `${settings}export const app = defineApp({ locales: [defineLocale("en", { messages: { settings: { store: { fields: { size: "Orders shown" } } } } })] })`,
      "other/app.ts": `${settings}export const app = defineApp({ locales: [] })`,
      "other/store.ts": `${settings}export const store = defineSettings({ id: "store", schema: z.object({ size: z.number().meta({ title: "Rows" }) }), defaults: { size: 1 } })`,
    })("other/store.ts")
    expect(text).toContain('label: "Rows"')
    expect(text).not.toContain("Orders shown")
  })
})

test("a filter only the service knows is a field function with no label, and brings no schema library", () => {
  const { text, notes } = migrated({
    "orders.ts": `${header}${order}
type OrderFilter = { customerId?: number; region?: string; late?: boolean; between?: { from: string } }
export const orders = defineResource<Order>()({ key: "orders", schema: order, service: larkfieldService<Order, OrderFilter>("/api/orders"), label: { one: "Order", other: "Orders" }, title: (row) => row.code, columns: [{ key: "code" }] })
`,
  })("orders.ts")
  expect(text).toContain("filters: { customerId: number(), region: text(), late: flag() }")
  expect(notes.join()).toContain("the service also filters by `between`")
})

const kept = (source: string) => todoNotes(source).map((note) => note.kept === true)

describe("a mark's answer", () => {
  const mark = "// TODO(app-sdk migrate): say it, or answer `migrate: kept`."

  test("keeps the place of the comment it's in, or of the one right above", () => {
    expect(kept(`${mark} migrate: kept\n${mark}\nx`)).toEqual([true, false])
    expect(kept(`${mark}\n// migrate: kept, on purpose\nx`)).toEqual([true])
    expect(kept(`${mark}\n${mark}\n  // migrate: kept\nx`)).toEqual([false, true])
    expect(kept(`${mark}\n${mark} migrate: kept\nx`)).toEqual([false, true])
  })

  test("isn't the mark's own words, nor code, nor a comment further down", () => {
    expect(kept(`${mark}\n${mark}`)).toEqual([false, false])
    expect(kept(`${mark}\nconst a = "migrate: kept"`)).toEqual([false])
    expect(kept(`${mark}\nx\n// migrate: kept`)).toEqual([false])
  })

  test("a computed `defineValues` answered in its comment isn't marked again", () => {
    const source = `import { defineValues } from "@eskais/app-sdk"\nexport const a = defineValues(all())\n`
    const once = migrated({ "a.ts": source })("a.ts")
    expect(once.notes).toHaveLength(1)
    const answered = once.text.trim().replace(/ \*\//u, " migrate: kept */")
    expect(migrated({ "a.ts": answered })("a.ts").text.trim()).toBe(answered)
  })
})
