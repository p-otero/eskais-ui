import { exampleFiles } from "../content/example-files"

type ExampleFile = { title: string; code: string; language: "tsx" }

const exampleSources = import.meta.glob<string>("../examples/*.tsx", { query: "?raw", import: "default" })

const extraSources = import.meta.glob<string>("../examples/*/*.{ts,tsx}", { query: "?raw", import: "default" })

const cache = new Map<string, Promise<readonly ExampleFile[]>>()

const consumerSource = (source: string) => source.replace(/\n*$/, "\n")

async function readFiles(name: string, files: readonly string[]) {
  return Promise.all(
    files.map(async (file) => {
      const load = extraSources[`../examples/${name}/${file}`] ?? exampleSources[`../examples/${file}`]
      if (!load) throw new Error(`${name} has no example file ${file}`)
      return { title: file, code: consumerSource(await load()), language: "tsx" } as const
    }),
  )
}

/** The example's source as a consumer would write it: its own files, then the demo, or nothing without one. */
function exampleSourceFiles(name: string): Promise<readonly ExampleFile[]> | undefined {
  const own = exampleFiles[name]
  if (!own && !exampleSources[`../examples/${name}.tsx`]) return undefined
  let promise = cache.get(name)
  if (!promise) {
    promise = own
      ? readFiles(name, [...own, `${name}.tsx`])
      : readFiles(name, [`${name}.tsx`]).then(([demo]) => [{ ...demo!, title: `${name}-demo.tsx` }])
    cache.set(name, promise)
  }
  return promise
}

export { exampleSourceFiles }
export type { ExampleFile }
