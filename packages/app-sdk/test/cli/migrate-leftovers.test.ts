import { join, resolve } from "node:path"

import { describe, expect, test } from "vitest"

import { leftovers } from "../../src/cli/fields/leftovers.ts"
import { FieldsMigration } from "../../src/cli/migrate-fields.ts"
import { importsMovedNames, migrateMovedNames, movedNames } from "../../src/cli/migrate-moved-names.ts"
import { migrateTypes } from "../../src/cli/migrate-types.ts"
import { readFileSync } from "node:fs"

const cwd = resolve(import.meta.dirname, "..", "fixtures", "no-such-app")

function left(sources: Record<string, string>) {
  const before = new Map(Object.entries(sources).map(([file, text]) => [join(cwd, file), text]))
  const fields = new FieldsMigration(cwd, [...before.keys()], before)
  const after = new Map([...before].map(([file, text]) => [file, fields.rewrite(file, text).source]))
  const { changed, named } = leftovers(cwd, { before, after, taken: fields.taken() })
  return {
    text: (file: string) => changed.get(join(cwd, file)) ?? after.get(join(cwd, file)) ?? "",
    messages: named.map(({ message }) => message),
  }
}

const words = `import { defineLocale } from "@eskais/app-sdk"
export function addWords(messages: object) {
  screens.push(defineLocale("en", { messages }))
}
`
const app = (more = "", catalog = "") => ({
  "words.ts": words,
  "orders.ts": `import { defineResource, defineValues, restService } from "@eskais/app-sdk"
import { z } from "zod"
import { addWords } from "./words"

addWords({
  resources: {
    orders: { one: "Order", other: "Orders", fields: { code: "Code", state: "State" }, values: { state: { open: "Open" } } },
  },${catalog}
})

export const State = { open: "open" } as const
export type State = (typeof State)[keyof typeof State]
const state = defineValues(State, { messages: "resources.orders.values.state" })
const order = z.object({ id: z.number(), code: z.string(), state: z.enum(State) })
export const orders = defineResource<z.infer<typeof order>>()({
  key: "orders",
  schema: order,
  service: restService("/api/orders"),
  title: (row) => row.code,
  columns: [{ key: "code" }, { key: "state", values: state }],
})
${more}`,
})

describe("what the conversion leaves with nobody to read it", () => {
  test("a catalog whose words are all in the definitions goes, and what only the old form read is named", () => {
    const { text, messages } = left(app())
    expect(text("orders.ts")).toContain('one: "Order"')
    expect(text("orders.ts")).not.toContain("addWords")
    expect(messages).toEqual(["nothing here uses `State` any more.", "nothing here uses `addWords` any more."])
  })

  test("a word something still asks for stays, alone", () => {
    const { text } = left(app('export const heading = () => t("resources.orders.fields.code")\n'))
    expect(text("orders.ts")).toMatch(
      /addWords\(\{\s*resources: \{\s*orders: \{\s*fields: \{\s*code: "Code",\s*\},?\s*\},?\s*\},?\s*\}\)/u,
    )
  })

  test("and so does one a template can make, and a screen's own", () => {
    const { text } = left(
      app(
        "export const heading = (key: string) => t(`resources.orders.fields.${key}`)\n",
        '\n  page: { title: "All orders" },',
      ),
    )
    expect(text("orders.ts")).toContain('fields: { code: "Code", state: "State" }')
    expect(text("orders.ts")).toContain('page: { title: "All orders" }')
    expect(text("orders.ts")).not.toContain('other: "Orders", fields')
  })

  test("a second language keeps every key", () => {
    const { text } = left({
      ...app(),
      "es.ts": `import { defineLocale } from "@eskais/app-sdk"
export const es = defineLocale("es", { messages: { resources: { orders: { one: "Pedido" } } } })
`,
    })
    expect(text("orders.ts")).toContain("addWords({")
  })

  test("an export another file uses isn't named", () => {
    const { messages } = left({
      ...app(),
      "page.ts": 'import { State } from "./orders"\nexport const first = State.open\n',
    })
    expect(messages.join(" ")).not.toContain("`State`")
  })
})

describe("a name a block's file no longer exports", () => {
  test("comes from the file that has it now", () => {
    const { source } = migrateMovedNames(
      'import { type ResourceOwnScreenProps, ResourceOwnScreen, ResourceScreen } from "@/components/ui/resource-screen"\n',
    )
    expect(source).toBe(
      'import { type ResourceOwnScreenProps, ResourceOwnScreen } from "@/components/ui/resource-own-screen"\nimport { ResourceScreen } from "@/components/ui/resource-screen"\n',
    )
    expect(importsMovedNames(source)).toBe(false)
  })

  test("is exported there", () => {
    const ui = resolve(import.meta.dirname, "..", "..", "..", "..", "registry", "ui")
    const read = (file: string) => {
      try {
        return readFileSync(join(ui, `${file}.tsx`), "utf8")
      } catch {
        return readFileSync(join(ui, `${file}.ts`), "utf8")
      }
    }
    for (const [from, names] of Object.entries(movedNames))
      for (const [name, to] of Object.entries(names)) {
        const exported = new RegExp(
          `export (?:const|function|type) ${name}\\b|export (?:type )?\\{[^}]*\\b${name}\\b`,
          "u",
        )
        expect(read(to), `${name} in ${to}`).toMatch(exported)
        expect(read(from), `${name} in ${from}`).not.toMatch(exported)
      }
  })
})

const fixed = (line: string, column: string, code: number, message: string, currency?: string) => {
  const file = join(cwd, "a.ts")
  const error = { file, line: 1, column: line.indexOf(column) + 1, code, message }
  return migrateTypes([error], new Map([[file, line]]), currency).get(file)
}

describe("what tsc says of the names 0.13 changed", () => {
  const gone = "Property 'currency' does not exist on type 'Locale'."

  test("a locale's currency is the app's, or it says where to put it", () => {
    const line = "const money = format(locale, { currency: locale.currency })"
    expect(fixed(line, "currency })", 2339, gone, "EUR")?.source).toBe(
      'const money = format(locale, { currency: "EUR" })',
    )
    expect(fixed(line, "currency })", 2339, gone)?.notes).toEqual([expect.objectContaining({ line: 1 })])
  })

  test("a label of any text is asked as one", () => {
    const line = "const text = methods.label(payment.method)"
    const message = "Argument of type 'string' is not assignable to parameter of type '\"card\" | \"cash\"'."
    expect(fixed(line, "payment.method", 2345, message)?.source).toBe(
      "const text = (methods.ownLabel(payment.method) ?? payment.method)",
    )
  })

  test("a block that isn't in the project is named by its item", () => {
    const line = 'import { ResourceOwnScreen } from "@/components/ui/resource-own-screen"'
    const message = "Cannot find module '@/components/ui/resource-own-screen' or its corresponding type declarations."
    expect(fixed(line, '"@', 2307, message)?.notes[0]?.message).toContain("add @eskais/resource-own-screen")
  })
})
