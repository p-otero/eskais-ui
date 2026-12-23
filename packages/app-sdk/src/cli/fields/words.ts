import { basename, dirname, sep } from "node:path"

import { readable } from "../../core/readable.ts"
import { findCatalogDirs, readCatalogJson } from "../i18n-files.ts"
import { type Expression, type Module, type Project } from "./project.ts"
import { chainOf, quoted, textOf } from "./syntax.ts"
import { existsSync, readdirSync } from "node:fs"
import { join } from "node:path"

type Catalog = {
  readonly file: string
  readonly code: string | undefined
  readonly words: ReadonlyMap<string, string>
  /** Its object, for one written in a source file. */
  readonly messages?: Expression
}

/** A text a definition asked the catalog for, and the file it's written in now. */
export type TakenWord = { readonly key: string; readonly text: string; readonly file: string }

const testFile = /\.(?:test|spec)\.[cm]?[jt]sx?$/u
const caller = /(?<![\w$.])([\w$]+)(?:\.strict)?\(\s*(?=["'{\w])/gu

const shared = (a: string, b: string) => {
  const [left, right] = [dirname(a).split(sep), dirname(b).split(sep)]
  let count = 0
  while (count < left.length && left[count] === right[count]) count += 1
  return count
}

const isUnder = (file: string, folder: string) => file.startsWith(`${folder}${sep}`)

const appFolder = (catalog: string) => {
  const folder = dirname(catalog)
  return /^(?:messages|locales?|i18n|catalogs?)$/u.test(basename(folder)) ? dirname(folder) : folder
}

/** The sentences the app's catalogs hold, read from `defineLocale`, a helper that adds words, and its JSON catalogs. */
export class SourceWords {
  readonly #catalogs = new Map<string, readonly Catalog[]>()
  readonly #apps = new Map<string, number>()
  readonly #helpers = new Map<string, boolean>()
  readonly taken: TakenWord[] = []
  readonly #json: readonly Catalog[]
  readonly #files: readonly string[]

  readonly project: Project

  constructor(project: Project, files: readonly string[]) {
    this.project = project
    this.#files = files.filter((file) => !testFile.test(file))
    this.#json = findCatalogDirs(project.cwd).flatMap((folder) =>
      existsSync(folder)
        ? readdirSync(folder)
            .filter((name) => name.endsWith(".json"))
            .flatMap((name) => {
              const read = readCatalogJson(join(folder, name))
              if (read instanceof Error) return []
              return [
                { file: join(folder, name), code: name.slice(0, -5), words: new Map(Object.entries(read.messages)) },
              ]
            })
        : [],
    )
  }

  /** The text of `key` as the catalog nearest to `module` words it, in English where there are several languages. */
  find(module: Module, key: string): string | undefined {
    const near = [...this.#in(module), ...this.#imported(module)]
    const rest = testFile.test(module.file) ? [] : this.#around(module)
    for (const group of [near, rest]) {
      const having = group.filter((catalog) => catalog.words.has(key))
      const english = having.find(({ code }) => code === undefined || /^en\b/iu.test(code)) ?? having[0]
      const text = english?.words.get(key)
      if (text !== undefined) {
        this.taken.push({ key, text, file: module.file })
        return text
      }
    }
    return undefined
  }

  /** Every catalog of the project but its tests'. */
  every(): Catalog[] {
    return [...this.#files.flatMap((file) => this.#in(this.project.module(file))), ...this.#json]
  }

  // Spec: a package with catalogs words its own resources; one with none may share another package's.
  #around(module: Module): Catalog[] {
    const every = [
      ...this.#files.flatMap((file) => (file === module.file ? [] : this.#in(this.project.module(file)))),
      ...this.#json,
    ].toSorted((a, b) => shared(b.file, module.file) - shared(a.file, module.file))
    const folder = this.project.packageFolder(module.file)
    const own = every.filter(({ file }) => this.project.packageFolder(file) === folder)
    if (own.length === 0) return every
    // Spec: a package of several apps words each one's definitions in that app's folder.
    return this.#appsIn(folder) > 1 ? own.filter(({ file }) => isUnder(module.file, appFolder(file))) : own
  }

  // Perf: asked once per package, not once per word.
  #appsIn(folder: string): number {
    const known = this.#apps.get(folder)
    if (known !== undefined) return known
    const count = this.#files.filter(
      (file) => this.project.packageFolder(file) === folder && /\bdefineApp\b/u.test(this.project.module(file).code),
    ).length
    this.#apps.set(folder, count)
    return count
  }

  #imported(module: Module): Catalog[] {
    const files = new Set(
      [...module.imports.values()].flatMap(({ from }) => this.project.fileOf(module.file, from) ?? []),
    )
    return [...files]
      .filter((file) => /\.[cm]?[jt]sx?$/u.test(file))
      .flatMap((file) => this.#in(this.project.module(file)))
  }

  #in(module: Module): readonly Catalog[] {
    const known = this.#catalogs.get(module.file)
    if (known !== undefined) return known
    const found: Catalog[] = []
    const saysCatalog = /\b(?:messages|resources)\s*:/u.test(module.code)
    const added = [...module.code.matchAll(caller)].map((match) => ({
      match,
      isHelper: this.#addsWords(module, match[1] ?? ""),
    }))
    if (saysCatalog || added.some(({ isHelper }) => isHelper))
      for (const { match, isHelper } of added) {
        if (!saysCatalog && !isHelper) continue
        const open = match.index + match[0].trimEnd().length - 1
        const at = module.code.indexOf("(", match.index)
        const call = chainOf(module, { start: match.index, end: this.#callEnd(module, at) })
        if (call === undefined || open < 0) continue
        const args = [call.root, ...call.steps].findLast((step) => step.call !== undefined)?.call?.args ?? []
        const locale = match[1] === "defineLocale"
        const last = args.at(-1)
        if (last === undefined) continue
        const object = this.project.entries({ module, span: last })
        const messages = locale
          ? object?.get("messages")
          : isHelper || object?.has("resources") === true
            ? { module, span: last }
            : undefined
        if (messages === undefined) continue
        const words = new Map<string, string>()
        this.#flatten(messages, "", words)
        const code = locale && args[0] !== undefined ? this.project.string({ module, span: args[0] }) : undefined
        found.push({ file: module.file, code, words, messages })
      }
    this.#catalogs.set(module.file, found)
    return found
  }

  // Spec: an app's own `addWords({ … })` takes a catalog when it hands what it's given to `defineLocale`.
  #addsWords(module: Module, name: string): boolean {
    if (name === "defineLocale") return false
    const imported = module.imports.get(name)
    const file = imported === undefined ? module.file : this.project.fileOf(module.file, imported.from)
    if (file === undefined || !/\.[cm]?[jt]sx?$/u.test(file)) return false
    const exported = imported?.imported ?? name
    const key = `${file}#${exported}`
    const known = this.#helpers.get(key)
    if (known !== undefined) return known
    const { code } = file === module.file ? module : this.project.module(file)
    const start = code.search(new RegExp(`\\b(?:function|const)\\s+${exported.replaceAll("$", "\\$")}\\b`, "u"))
    const end = start === -1 ? -1 : code.indexOf("\n}", start)
    const body = start === -1 ? "" : code.slice(start, end === -1 ? undefined : end)
    const adds = /\bdefineLocale\s*\(/u.test(body) && /=>|\bfunction\b/u.test(body)
    this.#helpers.set(key, adds)
    return adds
  }

  #callEnd({ code }: Module, open: number) {
    let depth = 0
    for (let at = open; at < code.length; at += 1) {
      if ("([{".includes(code[at] ?? "")) depth += 1
      else if (")]}".includes(code[at] ?? "") && (depth -= 1) === 0) return at + 1
    }
    return code.length
  }

  #flatten(expression: Expression, prefix: string, into: Map<string, string>) {
    const entries = this.project.entries(expression)
    for (const [key, value] of entries ?? []) {
      const path = prefix === "" ? key : `${prefix}.${key}`
      const text = this.project.string(value)
      if (text === undefined) this.#flatten(value, path, into)
      else into.set(path, text)
    }
  }
}

/** Words of a field or a value from the catalog: `fields.name`, or the `label` of one with parts of its own. */
export const fieldWords = (words: SourceWords, module: Module, place: string, key: string) =>
  words.find(module, `${place}.fields.${key}`) ?? words.find(module, `${place}.fields.${key}.label`)

/** A text option as source: a message the catalog words becomes its text, anything else stays. */
export function labelText(words: SourceWords, { module, span }: Expression): string {
  const text = textOf(module, span)
  const key = /^msg\(\s*(["'`])([^"'`$]+)\1\s*,?\s*\)$/u.exec(text)?.[2]
  const found = key === undefined ? undefined : words.find(module, key)
  return found === undefined || found.includes("{") ? text : quoted(found)
}

/** The object `defineValues` takes: each value with its words, and its tone when it has one. */
export function valuesObject(
  values: readonly string[],
  label: (value: string) => string | undefined,
  tone: (value: string) => string | undefined,
): string {
  const entries = values.map((value) => {
    const key = /^[A-Za-z_$][\w$]*$/u.test(value) ? value : quoted(value)
    const text = label(value) ?? quoted(readable(value))
    const colour = tone(value)
    return colour === undefined ? `${key}: ${text}` : `${key}: { label: ${text}, tone: ${colour} }`
  })
  return `{ ${entries.join(", ")} }`
}
