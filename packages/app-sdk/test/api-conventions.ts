import { readdirSync, readFileSync } from "node:fs"
import { join, relative } from "node:path"

type Member = { name: string; method: boolean; params: string[]; returns: string; type: string; deprecated: boolean }

type Declared = { name: string; members: Member[]; nested: Map<string, Declared> }

type Subject = { label: string; params: string[]; returns: string }

const positionalContext = new Set(["session", "notAllowed", "signal"])
const localeNames = new Set(["locale", "labels"])
const lifecycleVerbs = new Set(["guard", "watch", "connect", "queue"])
const resultReturning = new Set(["in", "for", "at", "open", "withRouter"])
const declarationTypeName = /(?:Options|Def|Defs|Labels|Context|Contract)$/u
const adapters = new Set(["backendSession", "tabChannel", "assignee", "defineAssignee"])

function filesOf(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return filesOf(path)
    return entry.name.endsWith(".d.ts") ? [path] : []
  })
}

/** Splits at the commas that aren't inside brackets, braces, parentheses or angle brackets. */
export function splitTopLevel(text: string): string[] {
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]!
    if ("([{<".includes(char)) depth += 1
    else if (")]}>".includes(char) && !(char === ">" && text[index - 1] === "=")) depth -= 1
    else if (char === "," && depth === 0) {
      parts.push(text.slice(start, index).trim())
      start = index + 1
    }
  }
  const last = text.slice(start).trim()
  return last === "" ? parts : [...parts, last]
}

function parenthesized(text: string, open: number): { inside: string; rest: string } {
  let depth = 0
  for (let index = open; index < text.length; index += 1) {
    const char = text[index]
    if (char === "(") depth += 1
    if (char === ")") {
      depth -= 1
      if (depth === 0) return { inside: text.slice(open + 1, index), rest: text.slice(index + 1) }
    }
  }
  return { inside: text.slice(open + 1), rest: "" }
}

function skipGenerics(text: string, at: number): number {
  if (text[at] !== "<") return at
  let depth = 0
  for (let index = at; index < text.length; index += 1) {
    if (text[index] === "<") depth += 1
    if (text[index] === ">" && text[index - 1] !== "=") depth -= 1
    if (depth === 0) return index + 1
  }
  return text.length
}

const memberLine = /^(?:readonly )?(\[?[\w$]+\]?)(\?)?(?=[(<:])/u

function memberOf(line: string, deprecated: boolean): Member | undefined {
  const match = memberLine.exec(line)
  if (!match) return undefined
  const name = match[1]!
  const after = skipGenerics(line, match[0].length)
  if (line[after] === "(") {
    const { inside, rest } = parenthesized(line, after)
    const returns = rest.replace(/^:\s*/u, "").replace(/;$/u, "")
    return { name, method: true, params: splitTopLevel(inside), returns, type: "", deprecated }
  }
  const type = line.slice(after).replace(/^:\s*/u, "").replace(/;$/u, "")
  const arrow = /^(?:<[^>]*>)?\(/u.test(type) ? type.indexOf("(") : -1
  if (arrow === -1) return { name, method: false, params: [], returns: "", type, deprecated }
  const { inside, rest } = parenthesized(type, arrow)
  return {
    name,
    method: true,
    params: splitTopLevel(inside),
    returns: rest.replace(/^\s*=>\s*/u, ""),
    type,
    deprecated,
  }
}

const typeStart = /^export (?:declare )?(?:type|interface) (\w+)\b.*\{$/u

const openParens = (line: string) =>
  [...line].reduce((depth, char) => depth + (char === "(" ? 1 : char === ")" ? -1 : 0), 0)
const functionStart = /^export declare function (\w+)/u

/** Every object type and exported function the declarations hold, read line by line as `tsc` writes them. */
export function readDeclarations(dist: string) {
  const types = new Map<string, Declared>()
  const functions: (Subject & { name: string; file: string })[] = []
  for (const file of filesOf(dist)) {
    const lines = readFileSync(file, "utf8").split(/\r?\n/u)
    const stack: Declared[] = []
    let deprecated = false
    let inComment = false
    let pending = ""
    for (const raw of lines) {
      const code = !inComment && !/^\s*(?:\/|\*)/u.test(raw)
      const opensCall = (stack.length > 0 || functionStart.test(raw.trim())) && openParens(raw) > 0
      if (pending !== "" || (code && opensCall)) {
        pending = `${pending}${pending === "" ? "" : " "}${raw.trim()}`
        if (openParens(pending) > 0) continue
      }
      const line = pending === "" ? raw.trim() : pending
      pending = ""
      if (inComment || line.startsWith("/**")) {
        if (line.includes("@deprecated")) deprecated = true
        inComment = !line.endsWith("*/")
        continue
      }
      if (stack.length === 0) {
        const opened = typeStart.exec(line)
        if (opened) {
          const declared: Declared = { name: opened[1]!, members: [], nested: new Map() }
          types.set(declared.name, declared)
          stack.push(declared)
        }
        const fn = functionStart.exec(line)
        if (fn && !deprecated) {
          const at = skipGenerics(line, line.indexOf(fn[1]!) + fn[1]!.length)
          const { inside, rest } = parenthesized(line, at)
          functions.push({
            name: fn[1]!,
            label: fn[1]!,
            params: splitTopLevel(inside),
            returns: rest.replace(/^:\s*/u, "").replace(/;$/u, ""),
            file: relative(dist, file).replaceAll("\\", "/"),
          })
        }
        deprecated = false
        continue
      }
      if (line === "};" || line === "}" || line.startsWith("}")) {
        stack.pop()
        deprecated = false
        continue
      }
      const member = memberOf(line, deprecated)
      deprecated = false
      if (!member) continue
      const owner = stack.at(-1)!
      owner.members.push(member)
      if (line.endsWith("{")) {
        const nested: Declared = { name: `${owner.name}.${member.name}`, members: [], nested: new Map() }
        owner.nested.set(member.name, nested)
        stack.push(nested)
      }
    }
  }
  return { types, functions }
}

const typeNames = (text: string) => [...text.matchAll(/\b([A-Z]\w*)\b/gu)].map((match) => match[1]!)

function paramParts(param: string) {
  const at = param.indexOf(":")
  const name = (at === -1 ? param : param.slice(0, at)).replace(/[?.]/gu, "").trim()
  const type = at === -1 ? "" : param.slice(at + 1).trim()
  return { name, type }
}

const isBag = (type: string) => type.startsWith("{") || declarationTypeName.test(type.replace(/<.*$/u, "").trim())

/** A rule broken by a non-deprecated member, as `Type.member: rule`. */
export function violations(dist: string): string[] {
  const { types, functions } = readDeclarations(dist)
  const found = new Set<string>()
  const seen = new Set<string>()

  const checkParams = (label: string, name: string, params: readonly string[]) => {
    for (const param of params) {
      const { name: paramName, type } = paramParts(param)
      if (positionalContext.has(paramName) && !isBag(type)) found.add(`${label}: context`)
      else if (/\bSession\b/u.test(type) && !isBag(type)) found.add(`${label}: context`)
      if (localeNames.has(paramName) && name !== "in") found.add(`${label}: locale`)
    }
  }

  const visit = (declared: Declared) => {
    if (seen.has(declared.name) || declarationTypeName.test(declared.name)) return
    seen.add(declared.name)
    for (const member of declared.members) {
      const label = `${declared.name}.${member.name}`
      const nested = declared.nested.get(member.name)
      if (nested && member.name !== "options") visit(nested)
      if (member.deprecated) continue
      if (member.name === "key") found.add(`${label}: identity`)
      if (member.name === "definition") found.add(`${label}: options`)
      if (member.method) {
        checkParams(label, member.name, member.params)
        if (/^check(?:[A-Z]\w*)?$/u.test(member.name) && !/^(?:Promise<)?Allowed>?$/u.test(member.returns))
          found.add(`${label}: check`)
        if (/^can[A-Z]/u.test(member.name)) found.add(`${label}: can`)
        if (lifecycleVerbs.has(member.name)) found.add(`${label}: lifecycle`)
        if (
          member.name === "attach" &&
          (member.params.length > 1 || member.params.some((p) => !isBag(paramParts(p).type)))
        )
          found.add(`${label}: lifecycle`)
        if (resultReturning.has(member.name)) for (const next of typeNames(member.returns)) follow(next)
      } else if (member.name !== "options") for (const next of typeNames(member.type)) follow(next)
    }
  }

  const follow = (name: string) => {
    const declared = types.get(name)
    if (declared) visit(declared)
  }

  for (const fn of functions) {
    const subject = /^(?:define|create)[A-Z]/u.test(fn.name) || adapters.has(fn.name)
    const hook = fn.file.startsWith("react/") && /^use[A-Z]/u.test(fn.name)
    if (!subject && !hook) continue
    checkParams(`${fn.name}()`, fn.name, fn.params)
    for (const next of typeNames(fn.returns)) follow(next)
  }
  return [...found].toSorted()
}

const constructorLine = /(?:throw|reject\()\s*new (Error|TypeError|RangeError|SyntaxError)\(/gu
const forbiddenFailure = /new ServiceFailure\(\s*serviceError\(\s*ServiceErrorKind\.forbidden/gu
const serverSideFile = /^(?:services|next\/server|drizzle)\//u

/** Per source file: misuse throws (`Error`, `TypeError`…) by count, and refusals thrown as a forbidden `ServiceFailure`. */
export function thrownClasses(src: string) {
  const misuse: Record<string, number> = {}
  const forbidden: string[] = []
  for (const file of filesOfSource(src)) {
    const path = relative(src, file).replaceAll("\\", "/")
    const text = readFileSync(file, "utf8")
    const count = [...text.matchAll(constructorLine)].length
    if (count > 0) misuse[path] = count
    if (!serverSideFile.test(path) && forbiddenFailure.test(text)) forbidden.push(path)
    forbiddenFailure.lastIndex = 0
  }
  return { misuse, forbidden }
}

function filesOfSource(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return filesOfSource(path)
    return /\.tsx?$/u.test(entry.name) ? [path] : []
  })
}
