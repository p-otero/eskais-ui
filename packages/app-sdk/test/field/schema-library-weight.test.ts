import { resolve } from "node:path"

import { rolldown } from "rolldown"
import { expect, test } from "vitest"

const root = resolve(import.meta.dirname, "..", "..", "..", "..")
const src = resolve(root, "packages", "app-sdk", "src")
const entryId = "\0schema-library-entry.ts"

async function schemaLibraryIn(source: string): Promise<string[]> {
  const bundle = await rolldown({
    input: entryId,
    external: (id) => !/^(zod|@\/|@eskais\/app-sdk|[./\0]|[A-Za-z]:)/u.test(id),
    resolve: {
      alias: {
        "@eskais/app-sdk/react": resolve(src, "react.ts"),
        "@eskais/app-sdk": resolve(src, "index.ts"),
        "@/components/ui": resolve(root, "registry", "ui"),
        "@/lib": resolve(root, "registry", "lib"),
      },
    },
    plugins: [
      {
        name: "schema-library-entry",
        resolveId: (id, importer) =>
          id === entryId
            ? id
            : importer === entryId && id === "zod"
              ? resolve(root, "node_modules/zod/index.js")
              : undefined,
        load: (id) => (id === entryId ? { code: source, moduleType: "tsx" } : undefined),
      },
    ],
  })
  try {
    const { output } = await bundle.generate({ format: "es" })
    const modules = output.flatMap((chunk) => (chunk.type === "chunk" ? Object.keys(chunk.modules) : []))
    expect(modules.some((id) => /[\\/]registry[\\/]ui[\\/]resource-page\.tsx$/u.test(id))).toBe(true)
    return modules.filter((id) => /[\\/]node_modules[\\/]zod[\\/]/u.test(id))
  } finally {
    await bundle.close()
  }
}

const appWith = (reasons: string, imported = "") => `
  import { defineApp, defineResource, restService } from "@eskais/app-sdk"
  import { data, number, text } from "@/components/ui/fields"
  import { ResourcePage } from "@/components/ui/resource-page"
  ${imported}
  const orders = defineResource("orders", {
    one: "Order",
    other: "Orders",
    service: restService("/api/orders"),
    title: (row) => row.code,
    fields: { id: number(), code: text({ label: "Code" }), version: ${reasons} },
    filters: { customer_id: number() },
  })
  export const app = defineApp({ resources: [orders] })
  export const Orders = () => <ResourcePage resource={orders} />
`

test("an app with no schema of its own ships no schema library, in the engine or the blocks", async () => {
  const [typed, checked] = await Promise.all([
    schemaLibraryIn(appWith("data<number>()")),
    schemaLibraryIn(appWith("data(z.number())", 'import { z } from "zod"')),
  ])
  expect(typed).toEqual([])
  expect(checked.length).toBeGreaterThan(0)
}, 60_000)
