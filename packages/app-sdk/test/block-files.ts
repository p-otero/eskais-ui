import { readFileSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"

const root = resolve(import.meta.dirname, "..", "..", "..")
export const blockFilesPath = resolve(import.meta.dirname, "..", "src", "cli", "block-files.ts")

type Item = { name: string; registryDependencies: string[]; files: { path: string; type: string }[] }

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null
const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((each): each is string => typeof each === "string") : []

function itemOf(value: unknown): Item | undefined {
  if (!isRecord(value) || typeof value.name !== "string" || !Array.isArray(value.files)) return undefined
  const files = value.files.flatMap((file: unknown) =>
    isRecord(file) && typeof file.path === "string" && typeof file.type === "string"
      ? [{ path: file.path, type: file.type }]
      : [],
  )
  return { name: value.name, registryDependencies: strings(value.registryDependencies), files }
}

/** Every file an App SDK block installs, by name, with the item that installs it. */
export function blockFiles(): Map<string, string> {
  const registry: unknown = JSON.parse(readFileSync(resolve(root, "registry.json"), "utf8"))
  const items: unknown[] =
    isRecord(registry) && Array.isArray(registry.items) ? Array.from<unknown>(registry.items) : []
  const files = new Map<string, string>()
  for (const item of items.flatMap((each) => itemOf(each) ?? [])) {
    if (!item.registryDependencies.some((name) => name.endsWith("eskais-app-sdk-skill"))) continue
    for (const file of item.files) {
      const name = file.path.split("/").at(-1) ?? ""
      if (file.type !== "registry:file" && !files.has(name)) files.set(name, item.name)
    }
  }
  return new Map([...files].toSorted(([a], [b]) => (a < b ? -1 : 1)))
}

export function blockFilesSource(files: ReadonlyMap<string, string>): string {
  const entries = [...files].map(([name, item]) => `  "${name}": "${item}",`).join("\n")
  return `// Spec: written by \`node test/block-files.ts --write\` from registry.json, the files every App SDK block installs.\n/** A block's file name, and the registry item that installs it. */\nexport const blockFiles: Readonly<Record<string, string>> = {\n${entries}\n}\n`
}

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv.includes("--write"))
  writeFileSync(blockFilesPath, blockFilesSource(blockFiles()))
