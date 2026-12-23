import { type MoneyUnits } from "../../field/field-constants.ts"
import { readFileSync } from "node:fs"
import { dirname, join, relative } from "node:path"

import { importSites, isAppSdk, type Wanted } from "./imports.ts"
import type { Expression, Module, Project } from "./project.ts"
import type { SchemaReader } from "./schema.ts"
import { labelText, type SourceWords } from "./words.ts"
import { readCode, textOf } from "./syntax.ts"

/** The field functions, by what they're called in the registry; App SDK's own are `textField`, `moneyField`… */
export const FieldFunction = {
  text: "text",
  number: "number",
  money: "money",
  date: "date",
  datetime: "datetime",
  time: "time",
  duration: "duration",
  color: "color",
  tags: "tags",
  recurrence: "recurrence",
  choice: "choice",
  flag: "flag",
  file: "file",
  image: "image",
  relation: "relation",
  lines: "lines",
  group: "group",
  data: "data",
} as const
export type FieldFunction = (typeof FieldFunction)[keyof typeof FieldFunction]

export const todoMark = "TODO(app-sdk migrate):"
/** What's converted whole and now does something it didn't. */
export const reviewMark = "REVIEW(app-sdk migrate):"

/** What a person writes in a mark's comment, or in the one below it, for a place that stays as it is. */
export const keptMark = "migrate: kept"

// Spec: a mark that explains the answer quotes it in backticks, and one line can hold the next field's mark.
export const answersKept = (comment: string): boolean => /(?<![\w`])migrate: kept\b(?!`)/u.test(comment)

export type AppMoney = { readonly currency: string | undefined; readonly units: MoneyUnits }

const importPath = /\bfrom\s+["']([^"'\n]*\/)resource-[\w-]+["']/u

function uiFolder(project: Project, file: string): string {
  for (let folder = dirname(file); ; folder = dirname(folder)) {
    const config = join(folder, "components.json")
    if (project.has(config)) {
      const found = /"ui"\s*:\s*"([^"]+)"/u.exec(readFileSync(config, "utf8"))?.[1]
      return found ?? "@/components/ui"
    }
    if (dirname(folder) === folder) return "@/components/ui"
  }
}

/** `text` as an expression, for an option the old definition didn't write. */
export const literalAt = ({ module }: FileWriter, text: string): Expression => ({
  module: { ...module, ...readCode(text) },
  span: { start: 0, end: text.length },
})

/** One file as it's rewritten: what it imports from where, and what's left to do by hand in it. */
export class FileWriter {
  readonly wanted: Wanted[] = []
  readonly sdk: string
  readonly #kit: string | undefined
  readonly #names = new Map<string, string>()

  readonly project: Project
  readonly module: Module
  readonly reader: SchemaReader
  readonly words: SourceWords
  /** The money of the app these definitions are in, said once in its `defineApp`. */
  readonly money: AppMoney | undefined

  constructor(project: Project, module: Module, reader: SchemaReader, words: SourceWords, money: AppMoney | undefined) {
    this.project = project
    this.module = module
    this.reader = reader
    this.words = words
    this.money = money
    const sdk = importSites(module)
      .map(({ from }) => from)
      .filter((from) => isAppSdk(project, module.file, from))
    const own = sdk.find((from) => from.startsWith("."))
    this.sdk = own === undefined ? "@eskais/app-sdk" : own.replace(/\/src\/.*$/u, "/src/index.ts")
    // Spec: App SDK's own tests have no registry, so they take the field functions without components.
    this.#kit =
      own === undefined
        ? `${importPath.exec(module.text)?.[1]?.replace(/\/$/u, "") ?? uiFolder(project, module.file)}/fields`
        : undefined
  }

  /** The local name of an export of App SDK, imported. */
  fromSdk(name: string): string {
    return this.#import(name, name, this.sdk)
  }

  /** A type App SDK exports, imported as one. */
  sdkType(name: string): string {
    this.wanted.push({ name, from: this.sdk, type: true })
    return name
  }

  /** The local name of a field function, imported from the registry's fields. */
  field(name: FieldFunction): string {
    const exported = this.#kit === undefined && name !== FieldFunction.data ? `${name}Field` : name
    return this.#import(exported, `${name}Field`, this.#kit ?? this.sdk)
  }

  #import(name: string, spare: string, from: string): string {
    const known = this.#names.get(name)
    if (known !== undefined) return known
    const already = importSites(this.module)
      .filter((site) => site.from === from && !site.type)
      .flatMap((site) => site.names)
      .find((each) => each.imported === name)
    const taken = already === undefined && this.#uses(name)
    const local = already?.name ?? (taken ? spare : name)
    this.#names.set(name, local)
    this.wanted.push(local === name ? { name, from } : { name, from, alias: local })
    return local
  }

  // Spec: a constant App SDK exports is the same one wherever the file imports it from.
  #uses(name: string): boolean {
    const imported = this.module.imports.get(name)
    if (imported !== undefined) return !isAppSdk(this.project, this.module.file, imported.from)
    // Spec: `number` is a type in most files, and a type doesn't take a value's name.
    if (name === FieldFunction.number)
      return /\b(?:const|let|var|function)\s+number\b|[{(,]\s*number\s*[,)}=]|(?<![\w$.])number\s*[.(]/u.test(
        this.module.code,
      )
    return new RegExp(
      `(?<![\\w$.])${name}(?![\\w$]|\\s*[:?])|\\.\\.\\.${name}\\b|\\b(?:const|let|var|function|class)\\s+${name}\\b`,
      "u",
    ).test(this.module.code)
  }

  /** The local name of another of the app's definitions, imported when it's in another file. */
  resource({ name, module }: { readonly name: string; readonly module: Module }): string | undefined {
    if (module.file === this.module.file) return name
    if (/\.(?:test|spec)\.[cm]?[jt]sx?$/u.test(module.file) || this.#uses(name))
      return this.#importedFrom(name, module.file)
    const path = relative(dirname(this.module.file), module.file).replaceAll("\\", "/")
    const extension = importSites(this.module).some(({ from }) => /^\..*\.tsx?$/u.test(from))
    const from = `${path.startsWith(".") ? "" : "./"}${extension ? path : path.replace(/\.[cm]?[jt]sx?$/u, "")}`
    this.wanted.push({ name, from })
    return name
  }

  #importedFrom(name: string, file: string): string | undefined {
    const imported = this.module.imports.get(name)
    return imported !== undefined && this.project.fileOf(this.module.file, imported.from) === file ? name : undefined
  }

  /** The local name of Zod, imported as a value: from where `source` has it, when this file doesn't. */
  zod(source?: Module): string {
    const found = [...this.module.imports].find(
      ([, { from, imported }]) => /^zod(?:\/|$)/u.test(from) && (imported === "z" || imported === "*"),
    )
    if (found !== undefined && !found[1].type) return found[0]
    const from = found?.[1].from ?? source?.imports.get("z")?.from ?? "zod"
    if (!this.wanted.some((each) => each.name === "z" && each.from === from)) this.wanted.push({ name: "z", from })
    return "z"
  }

  text({ module, span }: Expression): string {
    return textOf(module, span)
  }

  label(expression: Expression): string {
    return labelText(this.words, expression)
  }

  /** Whether an expression of another file reads the same in this one. */
  portable({ module, span }: Expression): boolean {
    if (module.file === this.module.file) return true
    const names = [...module.code.slice(span.start, span.end).matchAll(/(?<![\w$.])([A-Za-z_$][\w$]*)(?!\s*:)/gu)].map(
      (match) => match[1] ?? "",
    )
    return names.every(
      (name) => name === "z" || ["true", "false", "undefined", "null", "Number", "String", "Math"].includes(name),
    )
  }
}
