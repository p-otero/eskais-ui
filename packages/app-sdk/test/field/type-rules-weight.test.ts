import { resolve } from "node:path"

import { rolldown } from "rolldown"
import { expect, test } from "vitest"

const index = resolve(import.meta.dirname, "..", "..", "src", "index.ts")
const entryId = "\0type-rules-entry.ts"

const relationModules =
  /[\\/](field-through|field-child-rules|inline-row-fields|currency-paths|relation-rules|children-rules|related-title|name-hidden)\.ts$/

async function modulesIn(source: string): Promise<string[]> {
  const bundle = await rolldown({
    input: entryId,
    external: /^(react|react-dom|@tanstack\/[\w-]+)(\/.*)?$/,
    resolve: { alias: { "@eskais/app-sdk": index } },
    plugins: [
      {
        name: "type-rules-entry",
        resolveId: (id) => (id === entryId ? id : undefined),
        load: (id) => (id === entryId ? { code: source, moduleType: "ts" } : undefined),
      },
    ],
  })
  try {
    const { output } = await bundle.generate({ format: "es" })
    return output.flatMap((chunk) => (chunk.type === "chunk" ? Object.keys(chunk.modules) : []))
  } finally {
    await bundle.close()
  }
}

const rulesIn = async (source: string) =>
  (await modulesIn(source))
    .flatMap((id) => /[\\/]field[\\/]types[\\/]([\w-]+)-rules\.ts$/.exec(id)?.[1] ?? [])
    .toSorted()

const relationCodeIn = async (source: string) =>
  (await modulesIn(source)).flatMap((id) => relationModules.exec(id)?.[1] ?? []).toSorted()

const resourceOf = (fields: string, imported: string) => `
  import { data, defineResource, readOnlyService, ${imported} } from "@eskais/app-sdk"
  import { z } from "zod"
  export const notes = defineResource("notes", {
    one: "note",
    other: "notes",
    service: readOnlyService({ list: () => Promise.resolve({ items: [], total: 0 }), get: (id) => Promise.resolve({ id }) }),
    fields: { id: data(z.string()), ${fields} },
  })
`

test("a resource ships the checks of its fields' types and no other's", async () => {
  expect(await rulesIn(resourceOf("title: textField()", "textField"))).toEqual(["text"])
  expect(await rulesIn(resourceOf("title: textField(), due: dateField()", "dateField, textField"))).toEqual([
    "date",
    "text",
  ])
}, 60_000)

test("a resource without relation, lines or group ships none of what reads related records", async () => {
  expect(await relationCodeIn(resourceOf("title: textField()", "textField"))).toEqual([])
  expect(await relationCodeIn(resourceOf("items: linesField({ name: textField() })", "linesField, textField"))).toEqual(
    ["children-rules", "currency-paths", "field-child-rules", "field-through", "inline-row-fields"],
  )
}, 60_000)
