import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { basename, extname, join, relative, resolve } from "node:path"
import { parseArgs } from "node:util"

const usage = `node tooling/blind-agent/report.mjs <project> [--transcript <file>]… [--registry <registry.json>] [--json]

Reports what an agent built in <project>: its @eskais/app-sdk imports, the Eskais registry items installed,
the skill files it read (from its transcripts) and the patterns it wrote by hand instead.`

const repo = resolve(import.meta.dirname, "..", "..")
const sourceExtensions = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs"])
const skippedDirectories = new Set([
  "node_modules",
  ".next",
  "dist",
  "build",
  "out",
  ".git",
  ".agents",
  ".claude",
  ".turbo",
])

const handRolled = {
  effectFetch: "useEffect with fetch: data loading a resource or hook would do",
  loadingState: "useState for a loading flag",
  directToast: "a toast called by hand, outside an action's success or failure",
  roleCheck: "a role compared by hand, outside definePermissions",
}

function aliasDirectory(components, alias, fallback) {
  const value = components?.aliases?.[alias]
  if (typeof value !== "string") return fallback
  return value.replace(/^[@~#][^/]*\//, "src/")
}

function installedDirectories(project) {
  const file = join(project, "components.json")
  const components = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : undefined
  return {
    "registry:ui": aliasDirectory(components, "ui", "src/components/ui"),
    "registry:lib": aliasDirectory(components, "lib", "src/lib"),
    "registry:hook": aliasDirectory(components, "hooks", "src/hooks"),
    "registry:component": aliasDirectory(components, "components", "src/components"),
    "registry:block": aliasDirectory(components, "components", "src/components"),
  }
}

function installedPath(file, directories) {
  if (typeof file.target === "string" && file.target.startsWith("~/")) return file.target.slice(2)
  const directory = directories[file.type]
  return directory === undefined ? undefined : `${directory}/${basename(file.path)}`
}

function installedItems(project, registry) {
  const directories = installedDirectories(project)
  const items = []
  const owned = new Set()
  for (const item of registry.items) {
    const paths = (item.files ?? []).map((file) => installedPath(file, directories))
    if (paths.length === 0 || paths.some((path) => path === undefined || !existsSync(join(project, path)))) continue
    items.push(item.name)
    for (const path of paths) owned.add(path)
  }
  return { items, owned }
}

function sourceFiles(directory, project, found = []) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (skippedDirectories.has(entry.name)) continue
    const path = join(directory, entry.name)
    if (entry.isDirectory()) sourceFiles(path, project, found)
    else if (sourceExtensions.has(extname(entry.name))) found.push(relative(project, path).replaceAll("\\", "/"))
  }
  return found
}

function lineOf(text, index) {
  return text.slice(0, index).split("\n").length
}

function matchesOf(text, pattern) {
  return [...text.matchAll(pattern)].map((match) => lineOf(text, match.index))
}

function appSdkImports(text) {
  return [...text.matchAll(/import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+["'](@eskais\/app-sdk[^"']*)["']/g)].map(
    (match) => ({
      entry: match[2],
      names: match[1]
        .split(",")
        .map((name) => name.trim().replace(/^type\s+/, ""))
        .filter((name) => name !== ""),
    }),
  )
}

function findings(text) {
  const found = []
  const add = (kind, lines) => {
    for (const line of lines) found.push({ kind, line })
  }
  if (/\buseEffect\s*\(/.test(text)) add("effectFetch", matchesOf(text, /\b(?:fetch|axios(?:\.\w+)?)\s*\(/g))
  add(
    "loadingState",
    matchesOf(
      text,
      /const\s*\[\s*\w*(?:loading|pending|fetching|saving|submitting)\w*\s*,\s*\w+\s*\]\s*=\s*(?:React\.)?useState\b/gi,
    ),
  )
  add("directToast", matchesOf(text, /\btoast(?:\.(?:success|error|info|warning|message|promise))?\s*\(/g))
  if (!/\bdefinePermissions\s*\(/.test(text))
    add(
      "roleCheck",
      matchesOf(
        text,
        /\brole\s*(?:===|!==|==|!=)\s*["'`]|["'`]\w+["'`]\s*(?:===|!==)\s*\w*\.?role\b|\broles?\.includes\(\s*["'`]|\bhasRole\s*\(|\bisAdmin\b/g,
      ),
    )
  return found
}

function skillReads(transcripts) {
  const reads = new Map()
  for (const transcript of transcripts) {
    const text = readFileSync(transcript, "utf8").replaceAll("\\\\", "/").replaceAll("\\", "/")
    for (const match of text.matchAll(
      /(?:\.agents|\.claude)\/skills\/[\w.-]+\/[\w./-]+\.md|node_modules\/@eskais\/app-sdk\/(?:docs|skills)\/[\w./-]+\.md/g,
    )) {
      const path = match[0].replace(/^\.claude\//, ".agents/")
      reads.set(path, (reads.get(path) ?? 0) + 1)
    }
  }
  return [...reads.entries()]
    .map(([path, mentions]) => ({ path, mentions }))
    .toSorted((a, b) => a.path.localeCompare(b.path))
}

function dependsOnAppSdk(project) {
  const file = join(project, "package.json")
  if (!existsSync(file)) return false
  const manifest = JSON.parse(readFileSync(file, "utf8"))
  return "@eskais/app-sdk" in { ...manifest.dependencies, ...manifest.devDependencies }
}

export function report(project, registry, transcripts) {
  const { items, owned } = installedItems(project, registry)
  const files = sourceFiles(project, project).filter((file) => !owned.has(file))
  const imports = []
  const patterns = []
  for (const file of files) {
    const text = readFileSync(join(project, file), "utf8")
    for (const used of appSdkImports(text)) imports.push({ file, ...used })
    for (const finding of findings(text)) patterns.push({ file, ...finding })
  }
  return {
    project,
    dependsOnAppSdk: dependsOnAppSdk(project),
    appSdkImports: imports,
    installedItems: items,
    skillReads: skillReads(transcripts),
    handRolled: patterns,
    ownFiles: files.length,
  }
}

function printed(result) {
  const lines = [
    `Project: ${result.project}`,
    `@eskais/app-sdk in package.json: ${result.dependsOnAppSdk ? "yes" : "no"}`,
  ]
  const names = [...new Set(result.appSdkImports.flatMap((used) => used.names))].toSorted()
  lines.push(
    `\n@eskais/app-sdk imports: ${String(result.appSdkImports.length)} in ${String(new Set(result.appSdkImports.map((used) => used.file)).size)} files`,
  )
  for (const used of result.appSdkImports) lines.push(`  ${used.file}: ${used.entry} { ${used.names.join(", ")} }`)
  if (names.length > 0) lines.push(`  names: ${names.join(", ")}`)
  lines.push(`\nRegistry items installed: ${String(result.installedItems.length)}`)
  if (result.installedItems.length > 0) lines.push(`  ${result.installedItems.join(", ")}`)
  lines.push(`\nSkill files read: ${String(result.skillReads.length)}`)
  for (const read of result.skillReads) lines.push(`  ${read.path} (${String(read.mentions)})`)
  lines.push(
    `\nHand-rolled patterns in ${String(result.ownFiles)} files of its own: ${String(result.handRolled.length)}`,
  )
  for (const [kind, description] of Object.entries(handRolled)) {
    const hits = result.handRolled.filter((finding) => finding.kind === kind)
    lines.push(`  ${description}: ${String(hits.length)}`)
    for (const hit of hits) lines.push(`    ${hit.file}:${String(hit.line)}`)
  }
  return lines.join("\n")
}

export function main(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      transcript: { type: "string", multiple: true },
      registry: { type: "string", default: join(repo, "registry.json") },
      json: { type: "boolean", default: false },
      help: { type: "boolean", default: false },
    },
  })
  const [project] = positionals
  if (values.help || project === undefined || !existsSync(project) || !statSync(project).isDirectory()) {
    console.log(usage)
    return values.help ? 0 : 2
  }
  const result = report(resolve(project), JSON.parse(readFileSync(values.registry, "utf8")), values.transcript ?? [])
  console.log(values.json ? JSON.stringify(result, null, 2) : printed(result))
  return 0
}

if (import.meta.main === true || process.argv[1] === import.meta.filename)
  process.exitCode = main(process.argv.slice(2))
