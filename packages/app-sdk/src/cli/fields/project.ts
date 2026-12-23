import { existsSync, readFileSync, statSync } from "node:fs"
import { dirname, join, resolve } from "node:path"

import { aliasesOf } from "../tsconfig-paths.ts"
import {
  bare,
  chainOf,
  closingAt,
  membersOf,
  readCode,
  stringAt,
  textOf,
  trimmed,
  type Code,
  type Span,
} from "./syntax.ts"

export type Import = { readonly imported: string; readonly from: string; readonly type: boolean }
export type Declared = Span & {
  readonly name: string
  readonly value: Span
  readonly scope: Span
  readonly exported: boolean
}

export type Module = Code & {
  readonly file: string
  readonly imports: ReadonlyMap<string, Import>
  readonly declared: readonly Declared[]
}

/** An expression and the file it's written in. */
export type Expression = { readonly module: Module; readonly span: Span }

const importList =
  /\bimport\s+(type\s+)?(?:([\w$]+)\s*,?\s*)?(?:\{([^}]*)\}|\*\s+as\s+([\w$]+))?\s*from\s*["']([^"'\n]+)["']/gu
const declaration = /(?<![\w$.])(export\s+)?const\s+([\w$]+)\s*(?::[^=;]*?(?:=>[^=;]*?)*)?=(?![=>])\s*/gu
const enumeration = /(?<![\w$.])(export\s+)?(?:const\s+)?enum\s+([\w$]+)\s*(?=\{)/gu
const endings = ["", ".ts", ".tsx", ".mts", ".js", ".jsx", "/index.ts", "/index.tsx", "/index.js"]

function importsOf({ text, code }: Code): Map<string, Import> {
  const found = new Map<string, Import>()
  for (const match of text.matchAll(importList)) {
    if (!code.startsWith("import", match.index)) continue
    const [, type, byDefault, names = "", namespace, from = ""] = match
    if (byDefault !== undefined) found.set(byDefault, { imported: "default", from, type: type !== undefined })
    if (namespace !== undefined) found.set(namespace, { imported: "*", from, type: type !== undefined })
    for (const part of names.replaceAll(/\/\/[^\n]*|\/\*[\s\S]*?\*\//gu, "").split(",")) {
      const each = /^\s*(type\s+)?([\w$]+)(?:\s+as\s+([\w$]+))?\s*$/u.exec(part)
      if (each === null) continue
      const imported = each[2] ?? ""
      found.set(each[3] ?? imported, { imported, from, type: type !== undefined || each[1] !== undefined })
    }
  }
  return found
}

const continues = /^\s*(?:[.?:|&=+*,<)\]}(]|-(?!-)|\/(?![/*])|as\b|satisfies\b)/u
const unfinished = /(?:[=(,:|&?+*<]|=>|-)\s*$/u

/** Where the expression that starts at `start` ends: a `;`, a top-level `,`, or a line's end that finishes it. */
export function expressionEnd({ code }: Code, start: number): number {
  for (let at = start; at < code.length; at += 1) {
    const char = code[at] ?? ""
    if ("([{".includes(char)) {
      const close = closingAt(code, at)
      if (close === -1) return code.length
      at = close
    } else if (";)]}".includes(char)) return at
    else if (char === "\n" && !continues.test(code.slice(at, at + 200)) && !unfinished.test(code.slice(start, at)))
      return at
  }
  return code.length
}

function declaredIn(source: Code): Declared[] {
  const found: Declared[] = []
  const blocks: number[] = []
  const scopes = new Map<number, Span>()
  for (let at = 0; at < source.code.length; at += 1) {
    if (source.code[at] === "{") blocks.push(at)
    else if (source.code[at] === "}") {
      const open = blocks.pop()
      if (open !== undefined) scopes.set(open, { start: open, end: at })
    }
  }
  const ordered = [...scopes.values()].toSorted((a, b) => b.start - a.start)
  const whole = { start: 0, end: source.code.length }
  // Spec: an enum's braces hold its values by name, as a constant object's do.
  const all = [...source.code.matchAll(declaration), ...source.code.matchAll(enumeration)]
  for (const match of all) {
    const start = match.index + match[0].length
    const value = trimmed(source, { start, end: expressionEnd(source, start) })
    const scope = ordered.find((each) => each.start < match.index && each.end > match.index) ?? whole
    found.push({
      name: match[2] ?? "",
      start: match.index,
      end: value.end,
      value,
      scope,
      exported: match[1] !== undefined,
    })
  }
  return found
}

function isFile(path: string) {
  return existsSync(path) && statSync(path).isFile()
}

/** The project's files as the migration reads them: what a name stands for, in its file or the one it's imported from. */
export class Project {
  readonly #modules = new Map<string, Module>()
  readonly #saved = new Map<string, Module>()
  readonly #onDisk = new Map<string, boolean>()
  readonly #packages = new Map<string, string>()
  readonly #alias: (specifier: string) => string[]

  readonly cwd: string

  readonly #sources: ReadonlyMap<string, string>

  constructor(cwd: string, sources: ReadonlyMap<string, string> = new Map()) {
    this.cwd = cwd
    this.#sources = sources
    this.#alias = aliasesOf(cwd)
  }

  /** A file as it's saved or in `sources`, or with the `text` a rewrite gave it so far. */
  module(file: string, text?: string): Module {
    if (text !== undefined) return this.#read(file, text, this.#modules)
    return this.#saved.get(file) ?? this.#read(file, this.#sources.get(file) ?? readFileSync(file, "utf8"), this.#saved)
  }

  #read(file: string, text: string, into: Map<string, Module>): Module {
    const known = into.get(file)
    if (known?.text === text) return known
    const source = readCode(text)
    const made = { ...source, file, imports: importsOf(source), declared: declaredIn(source) }
    into.set(file, made)
    return made
  }

  // Perf: a definition asks for the same files at each of its names, and asking the disk was most of a migration.
  has(path: string): boolean {
    const known = this.#onDisk.get(path)
    if (known !== undefined) return known
    const found = this.#sources.has(path) || isFile(path)
    this.#onDisk.set(path, found)
    return found
  }

  /** The folder of the package a file is in. */
  packageFolder(file: string): string {
    const from = dirname(file)
    const known = this.#packages.get(from)
    if (known !== undefined) return known
    const isTop = this.has(join(from, "package.json")) || dirname(from) === from
    const folder = isTop ? from : this.packageFolder(from)
    this.#packages.set(from, folder)
    return folder
  }

  /** The file an import of `from` names, when it's one of the project's. */
  fileOf(from: string, specifier: string): string | undefined {
    const bases = specifier.startsWith(".") ? [resolve(dirname(from), specifier)] : this.#alias(specifier)
    for (const base of bases) {
      const candidates = [...endings.map((ending) => base + ending), base.replace(/\.js(x?)$/u, ".ts$1")]
      const found = candidates.find((each) => this.has(each))
      if (found !== undefined) return found
    }
    return undefined
  }

  /** What `name` holds where it's used at `at`. */
  named(module: Module, name: string, at = 0, seen: ReadonlySet<string> = new Set()): Expression | undefined {
    const local = module.declared
      .filter((each) => each.name === name && each.scope.start <= at && each.scope.end >= at)
      .toSorted((a, b) => b.scope.start - a.scope.start)[0]
    if (local !== undefined) return { module, span: local.value }
    const imported = module.imports.get(name)
    return imported === undefined ? undefined : this.#exported(module, imported.from, imported.imported, seen)
  }

  /** An export of a file imported whole: `order` of `import * as s`, written `s.order`. */
  within(module: Module, name: string, member: string): Expression | undefined {
    const imported = module.imports.get(name)
    return imported?.imported === "*" ? this.#exported(module, imported.from, member, new Set()) : undefined
  }

  #exported(module: Module, specifier: string, name: string, seen: ReadonlySet<string>): Expression | undefined {
    const file = this.fileOf(module.file, specifier)
    const visit = `${file ?? ""}#${name}`
    if (file === undefined || !/\.[cm]?[jt]sx?$/u.test(file) || seen.has(visit)) return undefined
    const visited = new Set([...seen, visit])
    const target = this.module(file)
    const own = target.declared.find((each) => each.name === name && each.scope.start === 0)
    if (own !== undefined) return { module: target, span: own.value }
    const passed = target.imports.get(name)
    if (passed !== undefined) return this.#exported(target, passed.from, passed.imported, visited)
    for (const match of target.text.matchAll(/\bexport\s+(?:\{([^}]*)\}|\*)\s*from\s*["']([^"'\n]+)["']/gu)) {
      const list = match[1]
      const renamed = list
        ?.split(",")
        .map((part) => part.trim().split(/\s+as\s+/u))
        .find((part) => (part[1] ?? part[0]) === name)?.[0]
      if (list !== undefined && renamed === undefined) continue
      const found = this.#exported(target, match[2] ?? "", renamed ?? name, visited)
      if (found !== undefined) return found
    }
    return undefined
  }

  /** The expression a name stands for, followed through constants, or the expression itself. */
  value({ module, span }: Expression, depth = 0): Expression {
    const at = bare(module, span)
    const text = textOf(module, at)
    if (depth > 8 || !/^[A-Za-z_$][\w$]*$/u.test(text)) return { module, span: at }
    const found = this.named(module, text, at.start)
    return found === undefined ? { module, span: at } : this.value(found, depth + 1)
  }

  /**
   * An object literal's members in order, its spreads and computed keys read; `undefined` when one can't be. A spread
   * that can't goes in `loose`, when it's given.
   */
  entries(expression: Expression, loose?: Span[]): Map<string, Expression> | undefined {
    const { module, span } = this.value(expression)
    const members = membersOf(module, span)
    if (members === undefined) return undefined
    const found = new Map<string, Expression>()
    for (const member of members) {
      if (member.spread === true) {
        const spread = this.entries({ module, span: member.value })
        if (spread === undefined && loose === undefined) return undefined
        if (spread === undefined) loose?.push(member)
        for (const [key, value] of spread ?? []) found.set(key, value)
        continue
      }
      const key = member.computed === undefined ? member.key : this.string({ module, span: member.computed })
      if (key === undefined) return undefined
      found.set(key, { module, span: member.value })
    }
    return found
  }

  /** A member of a constant object: `Segment.retail`, or of one of its own. */
  member(expression: Expression): Expression | undefined {
    const chain = chainOf(expression.module, expression.span)
    if (chain === undefined || chain.root.call !== undefined || chain.steps.some((step) => step.call)) return undefined
    const [first, ...others] = chain.steps
    const whole = first === undefined ? undefined : this.within(expression.module, chain.root.name, first.name)
    let now = whole ?? this.named(expression.module, chain.root.name, expression.span.start)
    for (const step of whole === undefined ? chain.steps : others)
      now = now === undefined ? undefined : this.entries(now)?.get(step.name)
    return now
  }

  /** The text an expression holds: a literal, a constant, or a member of a constant object. */
  string(expression: Expression): string | undefined {
    const value = this.value(expression)
    const literal = stringAt(value.module, value.span)
    if (literal !== undefined) return literal
    const member = this.member(value)
    if (member !== undefined) return this.string(member)
    // Spec: App SDK's constants hold their own name: `FieldKind.date` is "date".
    return /^[A-Z][A-Za-z]*\.([\w$]+)$/u.exec(textOf(value.module, value.span))?.[1]
  }
}
