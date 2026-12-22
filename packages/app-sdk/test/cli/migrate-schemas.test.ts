import { join, resolve } from "node:path"

import { describe, expect, test } from "vitest"

import { UnreadSchemas } from "../../src/cli/fields/unread-schemas.ts"
import { FieldsMigration } from "../../src/cli/migrate-fields.ts"

const cwd = resolve(import.meta.dirname, "..", "fixtures", "no-such-app")

function settled(sources: Record<string, string>, isWhole = true) {
  const before = new Map(Object.entries(sources).map(([file, text]) => [join(cwd, file), text]))
  const fields = new FieldsMigration(cwd, [...before.keys()], before)
  const after = new Map([...before].map(([file, text]) => [file, fields.rewrite(file, text).source]))
  const schemas = new UnreadSchemas(cwd, after, isWhole)
  const changed = schemas.settle(fields.converted())
  return {
    text: (file: string) => (changed.get(join(cwd, file)) ?? after.get(join(cwd, file)) ?? "").replaceAll(/\s+/gu, " "),
    notes: [...schemas.notes.values()].flatMap(({ notes }) => notes.map(({ message }) => message)),
  }
}

const parts = {
  schema: "z.object({ id: z.number(), code: z.string() })",
  service: 'restService<Order, number>("/api/orders")',
  title: "(row) => row.code",
}

const orders = (given: Partial<typeof parts> = {}, before = "", more = "") => {
  const { schema, service, title } = { ...parts, ...given }
  return `import { defineResource, restService } from "@eskais/app-sdk"
import { z } from "zod"
${before}
export const order = ${schema}
export type Order = z.infer<typeof order>

export const orders = defineResource<Order>()({
  key: "orders",
  schema: order,
  service: ${service},
  title: ${title},
  columns: [{ key: "code" }],
})
${more}`
}

describe("a schema whose fields say it all", () => {
  test("goes, with its type read from the fields and its service typed by them", () => {
    const { text, notes } = settled({ "orders.ts": orders() })
    expect(notes).toEqual([])
    expect(text("orders.ts")).not.toMatch(/order = z|z\.infer|restService</u)
    expect(text("orders.ts")).toContain("export type Order = Row<typeof orders>")
    expect(text("orders.ts")).toContain('restService("/api/orders")')
    expect(text("orders.ts")).toMatch(/import \{ [^}]*type Row[^}]*\} from "@eskais\/app-sdk"/u)
  })

  test("goes from a file of its own, whose type reads the definition's", () => {
    const whole = orders()
    const schema = `import { z } from "zod"\nexport const order = ${parts.schema}\nexport type Order = z.infer<typeof order>\n`
    const { text, notes } = settled({
      "schemas.ts": schema,
      "orders.ts": whole
        .replace(/export const order = .*\n/u, "")
        .replace(/export type Order = .*\n/u, "")
        .replace('import { z } from "zod"', 'import { order, type Order } from "./schemas"'),
    })
    expect(notes).toEqual([])
    expect(text("schemas.ts")).toContain("export type Order = Row<typeof orders>")
    expect(text("schemas.ts")).toMatch(
      /import \{ type orders \} from "\.\/orders"|import type \{ orders \} from "\.\/orders"/u,
    )
    expect(text("schemas.ts")).not.toContain("z.object")
    expect(text("orders.ts")).not.toContain("./schemas")
  })

  test("an export stays when only some of the project's files were read", () => {
    const { text } = settled({ "orders.ts": orders() }, false)
    expect(text("orders.ts")).toContain("export const order = z.object")
    expect(text("orders.ts")).toContain("Row<typeof orders>")
  })

  test("stays when its service checks the answers with it, and says so", () => {
    const { text, notes } = settled({ "orders.ts": orders({ service: 'checked<Order>("/api/orders", order)' }) })
    expect(notes).toEqual([expect.stringContaining("checks what the backend answers with it, and no field does")])
    expect(text("orders.ts")).toMatch(/TODO\(app-sdk migrate\): `order` .* export const order = z\.object/u)
    expect(text("orders.ts")).toContain("z.infer<typeof order>")
  })

  test("stays when something else reads it, named with its file", () => {
    const { notes } = settled({
      "orders.ts": orders(),
      "import.ts": 'import { order } from "./orders"\nexport const rows = order.array()\n',
      "barrel.ts": 'export * from "./orders"\n',
      "check.ts":
        'import { order } from "./barrel"\nexport function check(value: unknown) {\n  return order.parse(value)\n}\n',
    })
    expect(notes).toEqual([expect.stringMatching(/still read by .*`rows` in .*import\.ts, .*`check` in .*check\.ts/u)])
  })

  test.each([
    [
      "a transform of its own",
      { schema: "z.object({ id: z.number(), code: z.string().transform((v) => v.trim()) })" },
      "",
      "transform",
    ],
    [
      "a refinement another constant holds",
      { schema: "z.object({ id: z.number(), code })" },
      'const code = z.string().refine((v) => v !== "")',
      "refine",
    ],
    ["its type in the definition", { title: "(row: Order) => row.code" }, "", "reads `Order`"],
    [
      "its type in a function the definition calls",
      { title: "nameOf" },
      "const nameOf = (row: Order) => row.code",
      "reads `Order`",
    ],
  ])("stays with %s", (_name, given, before, message) => {
    const { text, notes } = settled({ "orders.ts": orders(given, before) })
    expect(notes).toEqual([expect.stringContaining(message)])
    expect(text("orders.ts")).toContain("z.infer<typeof order>")
    expect(text("orders.ts")).toContain("restService<Order, number>")
  })

  test("the type has another name where `Row` is taken", () => {
    const { text } = settled({
      "orders.ts": orders({}, 'import { Row } from "@/components/ui/row"', "export const Line = Row"),
    })
    expect(text("orders.ts")).toContain("Order = RecordRow<typeof orders>")
    expect(text("orders.ts")).toContain("type Row as RecordRow")
  })
})

describe("a list of records nothing showed", () => {
  const line = "z.object({ sku: z.string(), quantity: z.number() })"

  test("is its lines, whose fields nobody fills, to look at", () => {
    const { text } = settled({
      "orders.ts": orders({
        schema: `z.object({ id: z.number(), code: z.string(), lines: z.array(${line}).optional() })`,
      }),
    })
    expect(text("orders.ts")).toMatch(
      /REVIEW\(app-sdk migrate\): `lines` is on the record's page now.*lines: lines\( ?\{ ?sku: text\(\), quantity: number\(\),? ?\}, \{ readOnly: true, column: false, loaded: Loaded\.detail \}/u,
    )
  })

  test.each([`z.array(z.object({ sku: z.string(), tags: z.array(z.string()) }))`, `z.array(${line}).nullable()`])(
    "stays as it's read where a field can't say it: %s",
    (schema) => {
      const { text } = settled({
        "orders.ts": orders({ schema: `z.object({ id: z.number(), code: z.string(), lines: ${schema} })` }),
      })
      expect(text("orders.ts")).toContain("lines: data(")
    },
  )
})
