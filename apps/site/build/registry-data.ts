import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

import type { Plugin } from "vite"

import { extractAgentActions } from "../src/lib/extract-agent-actions.ts"
import { extractApi } from "../src/lib/extract-api.ts"

type Item = {
  name: string
  docs?: string
  dependencies?: string[]
  registryDependencies?: string[]
  files?: { path: string; type: string }[]
  [property: string]: unknown
}

const root = fileURLToPath(new URL("../../../", import.meta.url))
const registryFile = `${root}registry.json`.replaceAll("\\", "/")
const detailsModule = "virtual:item-details"
const listed = new Set(["name", "type", "title", "description", "meta"])

const sourceOf = /^registry\/(?:ui|lib|blocks)\/[^/]+\.tsx?$/

function readItems() {
  const { items }: { items: Item[] } = JSON.parse(readFileSync(registryFile, "utf8"))
  return items
}

const summary = (item: Item) => Object.fromEntries(Object.entries(item).filter(([key]) => listed.has(key)))

function details({ docs, dependencies = [], registryDependencies = [], files = [] }: Item) {
  const sources = files.filter((file) => sourceOf.test(file.path))
  const texts = sources.map(({ path }) => ({ path, text: readFileSync(`${root}${path}`, "utf8") }))
  const modules = texts.map(({ path, text }) => {
    const siblings = texts.filter((other) => other.path !== path).map((other) => other.text)
    return { path, api: extractApi(text, siblings.join("\n")) }
  })
  const agentActions = texts.flatMap(({ text }) => extractAgentActions(text))
  return { docs, dependencies, registryDependencies, modules, agentActions }
}

const asModule = (value: unknown) => `export default ${JSON.stringify(value)}`

/**
 * What the site shows of the registry, worked out in the build: `registry.json` as a list of names and descriptions,
 * and `virtual:item-details`, a loader per item for its docs, dependencies, the API of its files and the actions its
 * primitives offer agents.
 */
function registryData(): Plugin {
  return {
    name: "eskais-registry-data",
    enforce: "pre",
    resolveId(id) {
      return id.startsWith(detailsModule) ? `\0${id}` : undefined
    },
    load: {
      filter: { id: [/^\0virtual:item-details/, /registry\.json$/] },
      handler(id) {
        if (id === registryFile) return JSON.stringify({ items: readItems().map(summary) })
        if (!id.startsWith(`\0${detailsModule}`)) return undefined
        const name = id.slice(detailsModule.length + 2)
        if (!name) {
          const loaders = readItems().map((item) => `"${item.name}": () => import("${detailsModule}/${item.name}")`)
          return `export default { ${loaders.join(", ")} }`
        }
        const item = readItems().find((candidate) => candidate.name === name)
        return item && asModule(details(item))
      },
    },
  }
}

export { registryData }
