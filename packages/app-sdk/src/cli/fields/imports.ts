import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"

import { applyEdits, type Edit } from "../migrate-source.ts"
import type { Project } from "./project.ts"
import { readCode, type Code } from "./syntax.ts"

/** A name to import from `from`; `alias` when the file has another by that name. */
export type Wanted = { readonly name: string; readonly from: string; readonly alias?: string; readonly type?: boolean }

const declaration = /\bimport\s+(type\s+)?\{([^}]*)\}\s*from\s*(["'])([^"'\n]+)\3;?/gu
const sdkName = "@eskais/app-sdk"

export type ImportSite = {
  from: string
  type: boolean
  start: number
  end: number
  names: { text: string; imported: string; name: string }[]
}

export function importSites({ text, code }: Code): ImportSite[] {
  return [...text.matchAll(declaration)]
    .filter((match) => code.startsWith("import", match.index))
    .map((match) => ({
      from: match[4] ?? "",
      type: match[1] !== undefined,
      start: match.index,
      end: match.index + match[0].length,
      names: (match[2] ?? "")
        .split(",")
        .map((part) => part.trim())
        .filter((part) => part !== "")
        .map((part) => {
          const [imported = "", name = imported] = part.replace(/^type\s+/u, "").split(/\s+as\s+/u)
          return { text: part, imported, name }
        }),
    }))
}

const packages = new Map<string, string | undefined>()

function packageOf(folder: string): string | undefined {
  if (packages.has(folder)) return packages.get(folder)
  let name: string | undefined
  try {
    const read: unknown = JSON.parse(readFileSync(join(folder, "package.json"), "utf8"))
    name = typeof read === "object" && read !== null && "name" in read && typeof read.name === "string" ? read.name : ""
  } catch {
    name = dirname(folder) === folder ? undefined : packageOf(dirname(folder))
  }
  packages.set(folder, name)
  return name
}

/** Whether `from` is App SDK, by its name or, in its own repository, by its sources' path. */
export function isAppSdk(project: Project, file: string, from: string): boolean {
  if (from === sdkName || from.startsWith(`${sdkName}/`)) return true
  if (!from.startsWith(".")) return false
  const target = project.fileOf(file, from)
  return (
    target !== undefined &&
    /[\\/]src[\\/]/u.test(target) &&
    packageOf(dirname(target)) === sdkName &&
    packageOf(dirname(file)) === sdkName
  )
}

// Spec: `{ matches: "password" }` names an option, not what the file imports.
const used = (code: string, name: string) => {
  const own = name.replaceAll("$", "\\$")
  return new RegExp(`(?<![\\w$.])(?!(?<=[{,]\\s*)${own}\\s*:)${own}(?![\\w$])|\\.\\.\\.${own}\\b`, "u").test(code)
}

function withoutImports({ code }: Code, sites: readonly ImportSite[]) {
  return sites.reduceRight(
    (text, site) => text.slice(0, site.start) + " ".repeat(site.end - site.start) + text.slice(site.end),
    code,
  )
}

// Spec: a template's holes are code that `readCode` blanks, so names in them count as used.
const holes = (text: string) => [...text.matchAll(/\$\{([^}]*)\}/gu)].map((match) => match[1]).join("\n")

/** `text` with `wanted` imported, and without the imports `before` used and `text` doesn't. */
export function settleImports(text: string, before: string, wanted: readonly Wanted[]): string {
  const source = readCode(text)
  const sites = importSites(source)
  const old = readCode(before)
  const now = `${withoutImports(source, sites)}\n${holes(text)}`
  const earlier = `${withoutImports(old, importSites(old))}\n${holes(before)}`
  const dropped = (name: string) => used(earlier, name) && !used(now, name)
  const missing = wanted.filter(
    (each, index) =>
      used(now, each.alias ?? each.name) &&
      wanted.findIndex((other) => other.from === each.from && other.name === each.name) === index &&
      !(
        each.type === true &&
        sites.some((site) => site.from === each.from && site.names.some(({ name }) => name === each.name))
      ) &&
      !sites.some(
        (site) =>
          !site.type &&
          site.from === each.from &&
          site.names.some(({ text: own }) => own === specifier(each) || (each.type === true && own === each.name)),
      ),
  )
  const edits: Edit[] = []
  const placed = new Set<Wanted>()
  const last = lastImport(source)
  for (const site of sites) {
    const joining = site.type ? [] : missing.filter((each) => each.from === site.from && !placed.has(each))
    for (const each of joining) placed.add(each)
    const asValue = (name: string) => missing.some((each) => (each.alias ?? each.name) === name)
    const kept = site.names.filter(
      ({ name, text: own }) =>
        !((site.type || own.startsWith("type ")) && asValue(name)) &&
        (!dropped(name) || joining.some((each) => specifier(each) === name)),
    )
    if (kept.length === site.names.length && joining.length === 0) continue
    const names = [...kept.map((each) => each.text), ...joining.map(specifier)]
    if (names.length === 0) {
      edits.push({
        start: site.start,
        end: source.text[site.end] === "\n" && site.end !== last ? site.end + 1 : site.end,
        text: "",
      })
      continue
    }
    const list = names.toSorted((a, b) => order(a).localeCompare(order(b))).join(", ")
    edits.push({
      start: site.start,
      end: site.end,
      text: `import ${site.type ? "type " : ""}{ ${list} } from "${site.from}"`,
    })
  }
  const rest = missing.filter((each) => !placed.has(each))
  const isOwn = ({ from }: Wanted) => from.startsWith(".")
  const written = (each: readonly Wanted[], at: number) => {
    const lines = [...new Set(each.map(({ from }) => from))].map(
      (from) =>
        `import { ${each
          .filter((other) => other.from === from)
          .map(specifier)
          .join(", ")} } from "${from}"`,
    )
    const isFirst = last === 0 || at === first
    if (lines.length > 0)
      edits.push({ start: at, end: at, text: isFirst ? `${lines.join("\n")}\n` : `\n${lines.join("\n")}` })
  }
  const beforeOwn = lastImport(source, false)
  const first = last === 0 ? 0 : source.code.search(/^import\b/mu)
  written(
    rest.filter((each) => !isOwn(each)),
    beforeOwn === 0 ? first : beforeOwn,
  )
  written(rest.filter(isOwn), last)
  return applyEdits(text, edits)
}

const specifier = ({ name, alias, type }: Wanted) =>
  `${type === true ? "type " : ""}${alias === undefined || alias === name ? name : `${name} as ${alias}`}`
const order = (text: string) => `${text.startsWith("type ") ? "1" : "0"}${text.replace(/^type /u, "").toLowerCase()}`

function lastImport({ code, text }: Code, own = true): number {
  let end = 0
  for (const match of code.matchAll(/^import\b[^;]*?from\s*["'][^"'\n]*["'];?|^import\s*["'][^"'\n]*["'];?/gmu)) {
    const until = match.index + match[0].length
    if (own || !/["']\.[^"'\n]*["'];?$/u.test(text.slice(match.index, until))) end = until
  }
  return end
}
