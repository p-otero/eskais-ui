import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { dirname, join, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { format } from "oxfmt"

const packageRoot = resolve(import.meta.dirname, "..")
export const apiPath = join(packageRoot, "docs", "api.md")

const entryModules = {
  ".": "index.d.ts",
  "/react": "react/index.d.ts",
  "/next": "next/index.d.ts",
  "/next/server": "next/server/index.d.ts",
  "/openapi": "openapi/index.d.ts",
  "/query": "query/index.d.ts",
  "/testing": "testing/index.d.ts",
  "/appearance": "appearance/light.d.ts",
  "/files": "entry/files.d.ts",
  "/files/react": "react/entry/files.d.ts",
  "/live": "entry/live.d.ts",
  "/live/react": "react/entry/live.d.ts",
  "/history": "entry/history.d.ts",
  "/history/react": "react/entry/history.d.ts",
  "/features": "entry/features.d.ts",
  "/features/react": "react/entry/features.d.ts",
  "/settings": "entry/settings.d.ts",
  "/i18n": "entry/i18n.d.ts",
  "/spring": "entry/spring.d.ts",
  "/settings/react": "react/entry/settings.d.ts",
  "/auth": "entry/auth.d.ts",
  "/auth/react": "react/entry/auth.d.ts",
  "/vite": "vite/index.d.ts",
} as const

type Binding = { module: string; local: string }

type Module = {
  declarations: Map<string, { order: number; texts: string[] }>
  imports: Map<string, Binding>
  named: Map<string, Binding>
  stars: string[]
}

export type ReferenceBlock = { key: string; names: readonly string[]; code: string }

function skipString(source: string, at: number): number {
  const quote = source[at]
  let index = at + 1
  while (index < source.length && source[index] !== quote) index += source[index] === "\\" ? 2 : 1
  return index + 1
}

function skipTemplate(source: string, at: number): number {
  let index = at + 1
  while (index < source.length && source[index] !== "`") {
    if (source[index] === "\\") index += 2
    else if (source.startsWith("${", index)) index = skipBraces(source, index + 1)
    else index += 1
  }
  return index + 1
}

function skipBraces(source: string, at: number): number {
  let depth = 0
  let index = at
  while (index < source.length) {
    const char = source[index]
    if (char === '"' || char === "'") index = skipString(source, index)
    else if (char === "`") index = skipTemplate(source, index)
    else {
      if (char === "{") depth += 1
      if (char === "}") depth -= 1
      index += 1
      if (depth === 0) return index
    }
  }
  return index
}

const blockStatement = /^(?:export\s+)?(?:declare\s+)?(?:abstract\s+)?(?:interface|class|namespace|enum)\b/

function withoutLeadingComments(statement: string): string {
  return statement.replace(/^(?:\s|\/\*[\s\S]*?\*\/|\/\/[^\n]*\n)*/u, "")
}

function statementsOf(source: string): string[] {
  const statements: string[] = []
  let start = 0
  let depth = 0
  let index = 0
  const end = (at: number) => {
    statements.push(source.slice(start, at))
    start = at
  }
  while (index < source.length) {
    const char = source[index]
    if (source.startsWith("//", index)) {
      const lineEnd = source.indexOf("\n", index)
      index = lineEnd === -1 ? source.length : lineEnd
    } else if (source.startsWith("/*", index)) index = source.indexOf("*/", index + 2) + 2
    else if (char === '"' || char === "'") index = skipString(source, index)
    else if (char === "`") index = skipTemplate(source, index)
    else {
      if (char === "(" || char === "[" || char === "{") depth += 1
      if (char === ")" || char === "]" || char === "}") depth -= 1
      index += 1
      const closesBlock =
        char === "}" && depth === 0 && blockStatement.test(withoutLeadingComments(source.slice(start)))
      if (closesBlock || (char === ";" && depth === 0)) end(index)
    }
  }
  return statements.filter((statement) => withoutLeadingComments(statement).trim() !== "")
}

function lastJsdoc(statement: string): string | undefined {
  const leading = /^(?:\s|\/\*[\s\S]*?\*\/|\/\/[^\n]*\n)*/u.exec(statement)?.[0] ?? ""
  const docs = leading.match(/\/\*\*[\s\S]*?\*\//gu)
  return docs?.at(-1)
}

function moduleFile(from: string, specifier: string): string {
  return resolve(dirname(from), specifier.replace(/\.(?:tsx?|jsx?)$/u, ".d.ts"))
}

function bindingsOf(list: string): [string, string][] {
  return list
    .split(",")
    .map((part) => part.trim().replace(/^type\s+/u, ""))
    .filter((part) => part !== "")
    .map((part) => {
      const [local = part, exported = local] = part.split(/\s+as\s+/u)
      return [exported.trim(), local.trim()]
    })
}

const declarationPattern =
  /^(?:export\s+)?(?:declare\s+)?(?:abstract\s+)?(?:function|const|let|var|class|interface|type|enum|namespace)\s+([A-Za-z_$][\w$]*)/u

const modules = new Map<string, Module>()

function moduleOf(file: string): Module {
  const known = modules.get(file)
  if (known) return known
  const parsed: Module = { declarations: new Map(), imports: new Map(), named: new Map(), stars: [] }
  modules.set(file, parsed)
  const statements = statementsOf(readFileSync(file, "utf8"))
  for (const [order, statement] of statements.entries()) {
    const code = withoutLeadingComments(statement).trim()
    const star = /^export (?:type )?\* from "([^"]+)"/u.exec(code)
    const reexport = /^export (?:type )?\{([^}]*)\} from "([^"]+)"/u.exec(code)
    const localExport = /^export (?:type )?\{([^}]*)\};?$/u.exec(code)
    const imported = /^import (?:type )?\{([^}]*)\} from "([^"]+)"/u.exec(code)
    const declared = declarationPattern.exec(code)
    if (star) parsed.stars.push(moduleFile(file, star[1]!))
    else if (reexport)
      for (const [exported, local] of bindingsOf(reexport[1]!))
        parsed.named.set(exported, { module: moduleFile(file, reexport[2]!), local })
    else if (localExport)
      for (const [exported, local] of bindingsOf(localExport[1]!)) parsed.named.set(exported, { module: file, local })
    else if (imported)
      for (const [local, source] of bindingsOf(imported[1]!))
        parsed.imports.set(local, { module: moduleFile(file, imported[2]!), local: source })
    else if (declared) {
      const name = declared[1]!
      if (code.startsWith("export ")) parsed.named.set(name, { module: file, local: name })
      const doc = lastJsdoc(statement)
      const text = code.replace(/^export\s+/u, "")
      const entry = parsed.declarations.get(name) ?? { order, texts: [] }
      entry.texts.push(doc === undefined ? text : `${doc}\n${text}`)
      parsed.declarations.set(name, entry)
    }
  }
  return parsed
}

function exportsOf(file: string): Map<string, Binding> {
  const parsed = moduleOf(file)
  const all = new Map<string, Binding>()
  for (const star of parsed.stars) for (const [name, binding] of exportsOf(star)) all.set(name, binding)
  for (const [name, binding] of parsed.named) all.set(name, binding)
  return all
}

function declarationOf(binding: Binding): { file: string; order: number; texts: string[] } {
  const parsed = moduleOf(binding.module)
  const declared = parsed.declarations.get(binding.local)
  if (declared) return { file: binding.module, ...declared }
  const fromStar = parsed.stars.map((star) => exportsOf(star).get(binding.local)).find((found) => found !== undefined)
  const next = parsed.imports.get(binding.local) ?? parsed.named.get(binding.local) ?? fromStar
  if (!next || (next.module === binding.module && next.local === binding.local))
    throw new Error(`No declaration for ${binding.local} in ${binding.module}`)
  return declarationOf(next)
}

async function blockCode(bindings: readonly Binding[]): Promise<string> {
  const declarations = bindings.map(declarationOf)
  const unique = [...new Map(declarations.map((entry) => [`${entry.file}#${String(entry.order)}`, entry])).values()]
  unique.sort((a, b) => (a.file === b.file ? a.order - b.order : a.file < b.file ? -1 : 1))
  const source = unique.map((entry) => entry.texts.join("\n")).join("\n\n")
  const formatted = await format("reference.d.ts", source, { printWidth: 120, semi: false })
  if (formatted.errors.length > 0) throw new Error(formatted.errors.map((error) => error.message).join("\n"))
  return formatted.code.trim()
}

function groupKey(entry: string, entryFile: string, binding: Binding, dist: string): string {
  const path = relative(dirname(entryFile), binding.module)
    .replaceAll("\\", "/")
    .replace(/\.d\.ts$/u, "")
  if (entry === ".") return `. ${path.split("/")[0]!}`
  if (entry === "/react") return `/react ${path.split("/").pop()!}`
  if (entry.endsWith("/react") && entryFile.includes("entry"))
    return `${entry} ${relative(join(dist, "react"), binding.module)
      .replaceAll("\\", "/")
      .replace(/^hooks\//u, "")
      .replace(/\.d\.ts$/u, "")}`
  if (entryFile.includes("entry"))
    return `${entry} ${relative(dist, binding.module).replaceAll("\\", "/").split("/")[0]!}`
  return `${entry} ${relative(dist, entryFile)
    .replaceAll("\\", "/")
    .replace(/\/index\.d\.ts$/u, "")}`
}

/** Emits the declarations into a new temporary folder; the caller removes it. */
export function buildDeclarations(): string {
  const out = mkdtempSync(join(tmpdir(), "app-sdk-api-"))
  const tsc = join(
    dirname(createRequire(join(packageRoot, "package.json")).resolve("typescript/package.json")),
    "bin",
    "tsc",
  )
  const built = spawnSync(
    process.execPath,
    [tsc, "-p", join(packageRoot, "tsconfig.build.json"), "--outDir", out, "--emitDeclarationOnly"],
    { encoding: "utf8" },
  )
  if (built.status !== 0) throw new Error(`tsc failed:\n${built.stdout}${built.stderr}`)
  return out
}

/** The reference blocks docs/api.md must hold, generated from the declarations `tsc` emits for each entry. */
export async function referenceBlocks(): Promise<ReferenceBlock[]> {
  const dist = buildDeclarations()
  try {
    modules.clear()
    const groups = new Map<string, Map<string, Binding>>()
    for (const [entry, file] of Object.entries(entryModules)) {
      const entryFile = join(dist, file)
      const direct = moduleOf(entryFile)
      for (const [name, binding] of exportsOf(entryFile)) {
        const owner = direct.named.get(name)?.module ?? findStarOwner(direct, name) ?? binding.module
        const key = groupKey(entry, entryFile, { module: owner, local: name }, dist)
        const group = groups.get(key) ?? new Map<string, Binding>()
        group.set(name, binding)
        groups.set(key, group)
      }
    }
    return await Promise.all(
      [...groups].map(async ([key, group]) => ({
        key,
        names: [...group.keys()].toSorted(),
        code: await blockCode([...group.values()]),
      })),
    )
  } finally {
    rmSync(dist, { recursive: true, force: true })
  }
}

function findStarOwner(parsed: Module, name: string): string | undefined {
  return parsed.stars.find((star) => exportsOf(star).has(name))
}

const blockPattern = /<!-- reference (\S+ \S+) -->\n\n?```ts\n([\s\S]*?)\n```\n\n?<!-- \/reference -->/gu

export function documentedBlocks(markdown: string): Map<string, string> {
  return new Map([...markdown.matchAll(blockPattern)].map((match) => [match[1]!, match[2]!]))
}

export type ReferenceProblems = {
  missing: string[]
  unknown: string[]
  stale: string[]
  duplicated: string[]
  unplaced: boolean
}

const unplacedHeading = "## Unplaced reference"

/** Compares docs/api.md's reference blocks with the code: blocks missing from it, blocks for no entry, and stale ones. */
export function compareReference(markdown: string, blocks: readonly ReferenceBlock[]): ReferenceProblems {
  const documented = documentedBlocks(markdown)
  const expected = new Map(blocks.map((block) => [block.key, block]))
  const keys = [...markdown.matchAll(blockPattern)].map((match) => match[1]!)
  return {
    duplicated: [...new Set(keys.filter((key, index) => keys.indexOf(key) !== index))],
    unplaced: markdown.includes(unplacedHeading),
    missing: blocks.filter((block) => !documented.has(block.key)).map((block) => block.key),
    unknown: [...documented.keys()].filter((key) => !expected.has(key)),
    stale: blocks
      .filter((block) => documented.has(block.key) && documented.get(block.key) !== block.code)
      .map((block) => block.key),
  }
}

const fence = "```"

const referenceText = (key: string, code: string) =>
  `<!-- reference ${key} -->\n\n${fence}ts\n${code}\n${fence}\n\n<!-- /reference -->`

export function writeReference(markdown: string, blocks: readonly ReferenceBlock[]): string {
  const expected = new Map(blocks.map((block) => [block.key, block.code]))
  const placed = new Set<string>()
  const updated = markdown.replace(blockPattern, (whole, key: string) => {
    if (placed.has(key)) return ""
    const code = expected.get(key)
    if (code === undefined) return whole
    placed.add(key)
    return referenceText(key, code)
  })
  const unplaced = blocks.filter((block) => !placed.has(block.key))
  const tidy = updated.replace(/\n{3,}/gu, "\n\n")
  if (unplaced.length === 0) return tidy
  const appended = unplaced.map((block) => referenceText(block.key, block.code))
  return `${tidy.trimEnd()}\n\n${unplacedHeading}\n\n${appended.join("\n\n")}\n`
}

const platformNames = new Set([
  "createAgent",
  "createContext",
  "createPresignedPost",
  "createSignedUploadUrl",
  "createRoot",
  "defineConfig",
  "useCallback",
  "useContext",
  "useEffect",
  "useEffectEvent",
  "useId",
  "useMemo",
  "useMutation",
  "useParams",
  "usePathname",
  "useQuery",
  "useQueryClient",
  "useRef",
  "useRouter",
  "useSearchParams",
  "useState",
  "useSuspenseQuery",
  "useSyncExternalStore",
  "useTransition",
  "useTranslations",
])

const registryRoot = resolve(packageRoot, "../../registry")

function exportedNames(source: string): Set<string> {
  const names = new Set<string>()
  for (const match of source.matchAll(/^export (?:async )?(?:function|const|class|type|interface) (\w+)/gmu))
    names.add(match[1]!)
  for (const match of source.matchAll(/^export (?:type )?\{([^}]*)\}/gmu))
    for (const [exported] of bindingsOf(match[1]!)) names.add(exported)
  return names
}

/**
 * Whether a registry file exports a name: the blocks docs/api.md describes beside the package.
 *
 * Perf: the docs ask for a few names and the registry has over a thousand files, seconds to read on a busy machine, so
 * it reads the files named like the name first, then the shared ones in `lib`, and stops at the one that exports it.
 */
export function registryLookup(): (name: string) => boolean {
  const listed = spawnSync("git", ["ls-files", "ui", "lib", "blocks"], { cwd: registryRoot, encoding: "utf8" }).stdout
  const files = listed
    .split("\n")
    .filter((line) => /\.tsx?$/u.test(line))
    .map((path) => ({ path, words: new Set(path.split(/[^a-z\d]+/u)) }))
  const read = new Map<string, Set<string>>()
  const namesIn = (path: string) => {
    const names = read.get(path) ?? exportedNames(readFileSync(join(registryRoot, path), "utf8"))
    read.set(path, names)
    return names
  }
  return (name) => {
    const words = name.split(/(?=[A-Z])/u).map((word) => word.toLowerCase())
    const likeness = (file: (typeof files)[number]) =>
      words.filter((word) => file.words.has(word)).length + (file.words.has("lib") ? 0.5 : 0)
    return files.toSorted((a, b) => likeness(b) - likeness(a)).some(({ path }) => namesIn(path).has(name))
  }
}

function constantMembers(blocks: readonly ReferenceBlock[]): Map<string, Set<string>> {
  const members = new Map<string, Set<string>>()
  for (const block of blocks)
    for (const match of block.code.matchAll(/^declare const (\w+): \{\n([\s\S]*?)\n\}/gmu))
      members.set(match[1]!, new Set([...match[2]!.matchAll(/^\s*readonly (\w+):/gmu)].map((member) => member[1]!)))
  return members
}

const samplePattern = /```(?:ts|tsx|js|jsx)\n([\s\S]*?)\n```/gu

/**
 * Names in docs/api.md's prose and samples that no entry exports: an import from an entry that doesn't export it, a
 * `define…`, `create…` or `use…` that nothing exports, a constant's member that doesn't exist, and duplicated section
 * numbers.
 */
export function proseProblems(
  markdown: string,
  blocks: readonly ReferenceBlock[],
  isInRegistry: (name: string) => boolean,
): string[] {
  const problems: string[] = []
  const text = markdown.replace(blockPattern, "")
  const byEntry = new Map<string, Set<string>>()
  for (const block of blocks) {
    const entry = block.key.split(" ")[0]!
    const names = byEntry.get(entry) ?? new Set<string>()
    for (const name of block.names) names.add(name)
    byEntry.set(entry, names)
  }
  const everything = new Set([...byEntry.values()].flatMap((names) => [...names]))
  for (const sample of text.matchAll(samplePattern))
    for (const match of sample[1]!.matchAll(/import (?:type )?\{([^}]*)\} from "@eskais\/app-sdk(\/[\w/]+)?"/gu)) {
      const entry = match[2] ?? "."
      const exported = byEntry.get(entry)
      if (!exported) problems.push(`import from an entry that doesn't exist: @eskais/app-sdk${entry}`)
      else
        for (const [name] of bindingsOf(match[1]!))
          if (!exported.has(name)) problems.push(`@eskais/app-sdk${entry === "." ? "" : entry} doesn't export ${name}`)
    }
  const known = (name: string) => everything.has(name) || platformNames.has(name) || isInRegistry(name)
  for (const match of text.matchAll(/\b(?:define|create|use)[A-Z]\w*/gu))
    if (!known(match[0])) problems.push(`nothing exports ${match[0]}`)
  const members = constantMembers(blocks)
  for (const match of text.matchAll(/\b([A-Z]\w+)\.([a-z]\w*)\b/gu)) {
    const declared = members.get(match[1]!)
    if (declared && !declared.has(match[2]!)) problems.push(`${match[1]!} has no member ${match[2]!}`)
  }
  const headings = [...text.matchAll(/^#{2,4} (\d+(?:\.\d+)*)\.? /gmu)].map((match) => match[1]!)
  for (const [index, heading] of headings.entries())
    if (headings.indexOf(heading) !== index) problems.push(`section ${heading} is numbered twice`)
  return [...new Set(problems)]
}

const print = (text: string) => process.stdout.write(`${text}\n`)

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const blocks = await referenceBlocks()
  const prose = process.argv.indexOf("--prose")
  if (prose === -1) {
    if (process.argv.includes("--write")) writeFileSync(apiPath, writeReference(readFileSync(apiPath, "utf8"), blocks))
    const markdown = readFileSync(apiPath, "utf8")
    print(JSON.stringify(compareReference(markdown, blocks), null, 2))
    print(proseProblems(markdown, blocks, registryLookup()).join("\n") || "No prose problems.")
  } else {
    const file = process.argv[prose + 1]
    if (file === undefined) throw new Error("--prose needs a Markdown file")
    print(proseProblems(readFileSync(file, "utf8"), blocks, registryLookup()).join("\n") || "No problems.")
  }
}
