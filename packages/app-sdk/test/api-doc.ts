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
  "/testing": "testing/index.d.ts",
  "/drizzle": "drizzle/index.d.ts",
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
  if (entry === "/react") return `/react ${path.replace(/^hooks\//u, "")}`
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

export type ReferenceProblems = { missing: string[]; unknown: string[]; stale: string[] }

/** Compares docs/api.md's reference blocks with the code: blocks missing from it, blocks for no entry, and stale ones. */
export function compareReference(markdown: string, blocks: readonly ReferenceBlock[]): ReferenceProblems {
  const documented = documentedBlocks(markdown)
  const expected = new Map(blocks.map((block) => [block.key, block]))
  return {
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
    const code = expected.get(key)
    if (code === undefined) return whole
    placed.add(key)
    return referenceText(key, code)
  })
  const unplaced = blocks.filter((block) => !placed.has(block.key))
  if (unplaced.length === 0) return updated
  const appended = unplaced.map((block) => referenceText(block.key, block.code))
  return `${updated.trimEnd()}\n\n## Unplaced reference\n\n${appended.join("\n\n")}\n`
}

const platformNames = new Set([
  "createAgent",
  "createContext",
  "createPresignedPost",
  "createSignedUploadUrl",
  "createRoot",
  "useCallback",
  "useContext",
  "useEffect",
  "useEffectEvent",
  "useId",
  "useMemo",
  "useParams",
  "usePathname",
  "useQuery",
  "useQueryClient",
  "useRef",
  "useRouter",
  "useSearchParams",
  "useState",
  "useSyncExternalStore",
  "useTransition",
  "useTranslations",
])

const registryRoot = resolve(packageRoot, "../../registry")

/** Every name a registry file exports: the blocks docs/api.md describes beside the package. */
export function registryNames(): Set<string> {
  const names = new Set<string>()
  const files = spawnSync("git", ["ls-files", "ui", "lib", "blocks"], { cwd: registryRoot, encoding: "utf8" }).stdout
  for (const file of files.split("\n").filter((line) => /\.tsx?$/u.test(line))) {
    const source = readFileSync(join(registryRoot, file), "utf8")
    for (const match of source.matchAll(/^export (?:async )?(?:function|const|class|type|interface) (\w+)/gmu))
      names.add(match[1]!)
    for (const match of source.matchAll(/^export (?:type )?\{([^}]*)\}/gmu))
      for (const [exported] of bindingsOf(match[1]!)) names.add(exported)
  }
  return names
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
export function proseProblems(markdown: string, blocks: readonly ReferenceBlock[], registry: Set<string>): string[] {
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
  const known = (name: string) => everything.has(name) || registry.has(name) || platformNames.has(name)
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
    print(proseProblems(markdown, blocks, registryNames()).join("\n") || "No prose problems.")
  } else {
    const file = process.argv[prose + 1]
    if (file === undefined) throw new Error("--prose needs a Markdown file")
    print(proseProblems(readFileSync(file, "utf8"), blocks, registryNames()).join("\n") || "No problems.")
  }
}
