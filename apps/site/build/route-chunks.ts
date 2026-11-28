import { existsSync, readFileSync, rmSync } from "node:fs"
import { join } from "node:path"

type Chunk = { file: string; imports?: string[]; css?: string[] }
type Manifest = Record<string, Chunk>

const entry = "index.html"

function routeSources(route: string) {
  if (route === "/") return ["src/landing/landing.tsx"]
  if (route === "/debug/viewport") return ["src/debug/viewport.tsx"]
  if (!route.startsWith("/docs")) return ["src/not-found.tsx"]
  const docs = "src/docs/docs-routes.tsx"
  const component = /^\/docs\/components\/(.+)$/.exec(route)?.[1]
  if (component)
    return [
      docs,
      "src/docs/item-page.tsx",
      `virtual:item-details/${component}`,
      `src/examples/${component}.tsx`,
      `src/examples/${component}.tsx?raw`,
    ]
  if (route === "/docs/components") return [docs]
  return [docs, `src/guides/${route === "/docs" ? "installation" : route.slice("/docs/".length)}.tsx`]
}

/** Reads Vite's manifest, and removes it from the published files. */
function readManifest(outDir: string): Manifest {
  const folder = join(outDir, ".vite")
  const file = join(folder, "manifest.json")
  if (!existsSync(file)) throw new Error("The client build wrote no manifest")
  const manifest: Manifest = JSON.parse(readFileSync(file, "utf8"))
  rmSync(folder, { recursive: true })
  return manifest
}

function reach(manifest: Manifest, sources: string[]) {
  const seen = new Set<string>()
  const visit = (source: string) => {
    const chunk = manifest[source]
    if (!chunk) throw new Error(`The client build has no chunk for ${source}`)
    if (seen.has(source)) return
    seen.add(source)
    for (const next of chunk.imports ?? []) visit(next)
  }
  for (const source of sources) visit(source)
  return [...seen].flatMap((source) => manifest[source] ?? [])
}

/** The scripts and styles of a route's page, past the ones every page loads. */
function routeAssets(manifest: Manifest, route: string) {
  const shared = new Set(reach(manifest, [entry]).map((chunk) => chunk.file))
  const own = reach(manifest, routeSources(route)).filter((chunk) => !shared.has(chunk.file))
  const styles = new Set(reach(manifest, [entry]).flatMap((chunk) => chunk.css ?? []))
  return {
    scripts: own.map((chunk) => `/${chunk.file}`),
    styles: [...new Set(own.flatMap((chunk) => chunk.css ?? []))]
      .filter((file) => !styles.has(file))
      .map((file) => `/${file}`),
  }
}

export { readManifest, routeAssets, routeSources }
