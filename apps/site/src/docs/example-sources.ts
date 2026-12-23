import { exampleFiles } from "../content/example-files"

const TSX = "tsx"

type ExampleFile = { title: string; code: string; language: typeof TSX }

const exampleSources = import.meta.glob<string>("../examples/*.tsx", { query: "?raw", import: "default" })

const localSources = import.meta.glob<string>("../examples/*.{ts,tsx}", { query: "?raw", import: "default" })

const extraSources = import.meta.glob<string>("../examples/*/*.{ts,tsx}", { query: "?raw", import: "default" })

const fixtureSources = import.meta.glob<string>(
  ["../../../../test/fixtures/*.ts", "../../../showcase/src/sections/media-fixtures.ts"],
  { query: "?raw", import: "default" },
)

const fixturesHub = "fixtures"

const cache = new Map<string, Promise<readonly ExampleFile[]>>()

const consumerSource = (source: string) => source.replace(/\n*$/, "\n")

const file = (title: string, code: string): ExampleFile => ({ title, code: consumerSource(code), language: TSX })

const localModules = (source: string) => [
  ...new Set([...source.matchAll(/^(?:import|export|\})[^\n]*from "\.\/([\w-]+)"/gm)].map((match) => match[1]!)),
]

const namesOf = (list: string) =>
  list
    .split(",")
    .map((name) => name.replace(/^\s*type\s+/, "").trim())
    .filter(Boolean)

const importedFrom = (source: string, module: string) =>
  [...source.matchAll(new RegExp(`import\\s+(?:type\\s+)?\\{([^}]*)\\}\\s+from\\s+"\\./${module}"`, "g"))].flatMap(
    (match) => namesOf(match[1]!).map((name) => name.split(/\s+as\s+/)[0]!.trim()),
  )

const reexports = (hub: string) =>
  [...hub.matchAll(/export\s+(type\s+)?\{([^}]*)\}\s+from\s+"([^"]+)"/g)].map((match) => ({
    type: match[1] !== undefined,
    names: namesOf(match[2]!),
    path: match[3]!,
  }))

// Spec: examples/fixtures.ts only re-exports sample data kept with the tests, so the Code tab shows the files that
// hold what the example imports and a fixtures.ts that re-exports them beside it: the example compiles as shown.
async function fixtureFiles(source: string): Promise<ExampleFile[]> {
  const load = localSources[`../examples/${fixturesHub}.ts`]
  if (!load) return []
  const wanted = new Set(importedFrom(source, fixturesHub))
  const groups = new Map<string, { values: string[]; types: string[] }>()
  for (const { type, names, path } of reexports(await load())) {
    const used = names.filter((name) => wanted.has(name))
    if (used.length === 0) continue
    const group = groups.get(path) ?? { values: [], types: [] }
    group[type ? "types" : "values"].push(...used)
    groups.set(path, group)
  }
  const files: ExampleFile[] = []
  const hub: string[] = []
  for (const [path, { values, types }] of groups) {
    const loadFixture = fixtureSources[`${path}.ts`]
    if (!loadFixture) throw new Error(`examples/fixtures.ts re-exports ${path}, which the site can't read`)
    const name = path.split("/").at(-1)!
    // oxlint-disable-next-line no-await-in-loop -- files keep the order the hub lists them in
    files.push(file(`${name}.ts`, await loadFixture()))
    if (values.length > 0) hub.push(`export { ${values.join(", ")} } from "./${name}"`)
    if (types.length > 0) hub.push(`export type { ${types.join(", ")} } from "./${name}"`)
  }
  return files.length === 0 ? [] : [...files, file(`${fixturesHub}.ts`, hub.join("\n"))]
}

async function companionFiles(source: string, seen = new Set<string>()): Promise<ExampleFile[]> {
  const files: ExampleFile[] = []
  for (const module of localModules(source)) {
    if (seen.has(module)) continue
    seen.add(module)
    if (module === fixturesHub) {
      // oxlint-disable-next-line no-await-in-loop -- files keep the order the example imports them in
      files.push(...(await fixtureFiles(source)))
      continue
    }
    const title = [`${module}.ts`, `${module}.tsx`].find((name) => localSources[`../examples/${name}`])
    if (title === undefined) continue
    // oxlint-disable-next-line no-await-in-loop -- files keep the order the example imports them in
    const code = await localSources[`../examples/${title}`]!()
    // oxlint-disable-next-line no-await-in-loop -- a module's own imports come before it
    files.push(...(await companionFiles(code, seen)), file(title, code))
  }
  return files
}

async function readFiles(name: string, files: readonly string[]) {
  return Promise.all(
    files.map(async (title) => {
      const load = extraSources[`../examples/${name}/${title}`] ?? exampleSources[`../examples/${title}`]
      if (!load) throw new Error(`${name} has no example file ${title}`)
      return file(title, await load())
    }),
  )
}

async function demoFiles(name: string): Promise<readonly ExampleFile[]> {
  const [demo] = await readFiles(name, [`${name}.tsx`])
  return [...(await companionFiles(demo!.code, new Set([name]))), { ...demo!, title: `${name}-demo.tsx` }]
}

/**
 * The example's source as a consumer would write it: its own files, the modules beside it that it imports, then the
 * demo, or nothing without one.
 */
function exampleSourceFiles(name: string): Promise<readonly ExampleFile[]> | undefined {
  const own = exampleFiles[name]
  if (!own && !exampleSources[`../examples/${name}.tsx`]) return undefined
  let promise = cache.get(name)
  if (!promise) {
    promise = own ? readFiles(name, [...own, `${name}.tsx`]) : demoFiles(name)
    cache.set(name, promise)
  }
  return promise
}

export { exampleSourceFiles }
export type { ExampleFile }
