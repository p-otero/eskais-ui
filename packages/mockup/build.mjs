import { copyFileSync, rmSync } from "node:fs"
import { join, resolve } from "node:path"
import { build } from "rolldown"

const here = import.meta.dirname
const dist = process.argv[2] === undefined ? join(here, "dist") : resolve(process.argv[2])

rmSync(dist, { recursive: true, force: true })
await build({
  cwd: here,
  input: "npm/cli.ts",
  platform: "node",
  external: ["rolldown"],
  output: { dir: dist, format: "esm", entryFileNames: "cli.js", chunkFileNames: "[name].js" },
})
copyFileSync(join(here, "src", "template.html"), join(dist, "template.html"))
