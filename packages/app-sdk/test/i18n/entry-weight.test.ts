import { resolve } from "node:path"

import { rolldown } from "rolldown"
import { expect, test } from "vitest"

import { catalogPart, primitiveEntries, wholeCatalog } from "../primitive-entries.ts"

const index = resolve(import.meta.dirname, "..", "..", "src", "index.ts")
const entryId = "\0primitive-entry.ts"
const external = /^(react|react-dom|@tanstack\/[\w-]+)(\/.*)?$/
const sharedParts = /[\\/]catalog-en-(parts|fields|governance|refusals)\.ts$/

async function modulesOf(source: string): Promise<string[]> {
  const bundle = await rolldown({
    input: entryId,
    external,
    resolve: { alias: { "@eskais/app-sdk": index } },
    plugins: [
      {
        name: "primitive-entry",
        resolveId: (id) => (id === entryId ? id : undefined),
        load: (id) => (id === entryId ? { code: source, moduleType: "ts" } : undefined),
      },
    ],
  })
  try {
    const { output } = await bundle.generate({ format: "es" })
    const chunks = new Map(
      output.flatMap((chunk) => (chunk.type === "chunk" ? [[chunk.fileName, chunk] as const] : [])),
    )
    const loaded = new Set(output.flatMap((chunk) => (chunk.type === "chunk" && chunk.isEntry ? [chunk.fileName] : [])))
    for (const name of loaded) for (const imported of chunks.get(name)?.imports ?? []) loaded.add(imported)
    return [...loaded].flatMap((name) => Object.keys(chunks.get(name)?.modules ?? {}))
  } finally {
    await bundle.close()
  }
}

test.each(Object.entries(primitiveEntries))(
  "%s loads no catalog but the parts its refusals word, no React, and Zod only when it imports it",
  async (_name, source) => {
    const modules = await modulesOf(source)
    expect(modules.filter((id) => wholeCatalog.test(id))).toEqual([])
    expect(modules.filter((id) => catalogPart.test(id) && !sharedParts.test(id))).toEqual([])
    expect(modules.filter((id) => /[\\/]src[\\/](react|next)[\\/]/.test(id))).toEqual([])
    expect(modules.some((id) => /[\\/]zod[\\/]/.test(id))).toBe(source.includes('from "zod"'))
  },
  60_000,
)
