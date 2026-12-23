import { existsSync, readFileSync } from "node:fs"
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

const examples = `${root}apps/site/src/examples/`
const alwaysThere = new Set(["react", "react-dom"])

const packageName = (dependency: string) => {
  const at = dependency.indexOf("@", 1)
  return at === -1 ? dependency : dependency.slice(0, at)
}

const itemName = (dependency: string) => dependency.replace(/^@eskais\//, "")

function closureOf(name: string, byName: Map<string, Item>) {
  const seen = new Set<string>()
  const visit = (next: string) => {
    if (seen.has(next)) return
    seen.add(next)
    for (const dependency of byName.get(next)?.registryDependencies ?? []) visit(itemName(dependency))
  }
  visit(name)
  return [...seen].map((each) => byName.get(each)).filter((each) => each !== undefined)
}

function installSize(closure: Item[]) {
  return {
    items: closure.length,
    files: closure.reduce((total, each) => total + (each.files?.length ?? 0), 0),
    packages: [...new Set(closure.flatMap((each) => (each.dependencies ?? []).map(packageName)))].toSorted(),
    themes: closure.filter((each) => each.type === "registry:theme").map((each) => each.name),
  }
}

const importPath = /^(?:import|export|\})[^\n]*from "([^"]+)"/gm

function exampleAndLocalModules(name: string) {
  const texts: string[] = []
  const visit = (file: string) => {
    if (!existsSync(file) || texts.length > 20) return
    const text = readFileSync(file, "utf8")
    texts.push(text)
    for (const [, path] of text.matchAll(importPath)) {
      if (!path!.startsWith("./") || path!.includes("?")) continue
      const base = `${examples}${path!.slice(2)}`
      const found = [`${base}.ts`, `${base}.tsx`].find((candidate) => existsSync(candidate))
      if (found) visit(found)
    }
  }
  visit(`${examples}${name}.tsx`)
  return texts
}

function ownerOf(specifier: string, owners: Map<string, string>) {
  const folder = specifier.startsWith("@/components/ui/")
    ? `registry/ui/${specifier.slice("@/components/ui/".length)}`
    : specifier.startsWith("@/lib/")
      ? `registry/lib/${specifier.slice("@/lib/".length)}`
      : `registry/blocks/${specifier.slice("@/components/".length)}`
  return [".tsx", ".ts", "/index.tsx", "/index.ts"]
    .map((extension) => owners.get(`${folder}${extension}`))
    .find(Boolean)
}

function exampleNeeds(name: string, closure: Item[], owners: Map<string, string>) {
  const installed = new Set(closure.map((each) => each.name))
  const packages = new Set(installSize(closure).packages)
  const items = new Set<string>()
  const extra = new Set<string>()
  for (const text of exampleAndLocalModules(name)) {
    for (const [, specifier] of text.matchAll(importPath)) {
      if (specifier!.startsWith(".")) continue
      if (specifier!.startsWith("@/")) {
        const owner = ownerOf(specifier!, owners)
        if (owner && !installed.has(owner)) items.add(owner)
        continue
      }
      const parts = specifier!.split("/")
      const bare = specifier!.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0]!
      if (!packages.has(bare) && !alwaysThere.has(bare)) extra.add(bare)
    }
  }
  return { items: [...items].toSorted(), packages: [...extra].toSorted() }
}

function details(item: Item, all: Item[]) {
  const { docs, dependencies = [], registryDependencies = [], files = [] } = item
  const sources = files.filter((file) => sourceOf.test(file.path))
  const texts = sources.map(({ path }) => ({ path, text: readFileSync(`${root}${path}`, "utf8") }))
  const modules = texts.map(({ path, text }) => {
    const siblings = texts.filter((other) => other.path !== path).map((other) => other.text)
    return { path, api: extractApi(text, siblings.join("\n")) }
  })
  const agentActions = texts.flatMap(({ text }) => extractAgentActions(text))
  const byName = new Map(all.map((each) => [each.name, each]))
  const owners = new Map(all.flatMap((each) => (each.files ?? []).map((file) => [file.path, each.name] as const)))
  const closure = closureOf(item.name, byName)
  return {
    docs,
    dependencies,
    registryDependencies,
    modules,
    agentActions,
    install: installSize(closure),
    exampleNeeds: exampleNeeds(item.name, closure, owners),
  }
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
        const items = readItems()
        const item = items.find((candidate) => candidate.name === name)
        return item && asModule(details(item, items))
      },
    },
  }
}

export { readItems, registryData, root }
