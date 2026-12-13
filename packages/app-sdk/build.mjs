import { spawnSync } from "node:child_process"
import { readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"

const here = import.meta.dirname
const dist = join(here, "dist")

rmSync(dist, { recursive: true, force: true })
const tsc = join(dirname(createRequire(join(here, "package.json")).resolve("typescript/package.json")), "bin", "tsc")
const built = spawnSync(process.execPath, [tsc, "-p", join(here, "tsconfig.build.json")], { stdio: "inherit" })
if (built.status !== 0) process.exit(built.status ?? 1)

// Workaround: rewriteRelativeImportExtensions rewrites the JavaScript only; declarations keep the source's `.ts`.
for (const entry of readdirSync(dist, { recursive: true, encoding: "utf8" })) {
  if (!entry.endsWith(".d.ts")) continue
  const file = join(dist, entry)
  const source = readFileSync(file, "utf8")
  const rewritten = source.replaceAll(/(from\s+|import\()"(\.{1,2}\/[^"]+)\.tsx?"/g, '$1"$2.js"')
  if (rewritten !== source) writeFileSync(file, rewritten)
}
