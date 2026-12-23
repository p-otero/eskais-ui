import { dirname, relative } from "node:path"

import { applyEdits, lineAt, type Edit, type MigrationNote } from "../migrate-source.ts"
import { commented } from "./draft.ts"
import { importSites, settleImports, type Wanted } from "./imports.ts"
import { declarationRemoved, declarations, withoutOrphans } from "./orphans.ts"
import { Project, type Module } from "./project.ts"
import { readCode, type Span } from "./syntax.ts"
import { keptMark } from "./writer.ts"

/** A definition whose fields say what its schema did, and where that schema is: here or in a file it imported it from. */
export type Converted = {
  readonly file: string
  readonly resource: string
  readonly schema: string
  readonly home: { readonly file: string; readonly name: string }
}

type Texts = ReadonlyMap<string, string>
type Found = Span & { readonly file: string }

const testFile = /\.(?:test|spec)\.[cm]?[jt]sx?$/u
const sdk = "@eskais/app-sdk"
// Spec: what a schema does to a value and no field does.
const beyondFields =
  /(?<![\w$])(transform|superRefine|refine|pipe|preprocess|codec|coerce|catch|overwrite|brand)\s*[.(]/u

const escaped = (name: string) => name.replaceAll("$", "\\$")
const word = (name: string) => `(?<![\\w$.])${escaped(name)}(?![\\w$])`
const within = ({ start, end }: Span, at: number) => at >= start && at < end

function heldAt(module: Module, name: string): Span | undefined {
  const constant = module.declared.find((each) => each.name === name && each.scope.start === 0)
  if (constant !== undefined) return constant
  const start = module.code.search(new RegExp(`\\bfunction\\s+${escaped(name)}\\b`, "u"))
  const end = start === -1 ? -1 : module.code.indexOf("\n}", start)
  return end === -1 ? undefined : { start, end }
}

export class UnreadSchemas {
  readonly #texts: Map<string, string>
  readonly #project: Project
  readonly #isWhole: boolean

  readonly notes = new Map<string, { notes: MigrationNote[]; text: string }>()

  /** `isWhole` when the files are the whole project's, so an export none of them reads is read by nobody. */
  constructor(cwd: string, texts: Texts, isWhole: boolean) {
    this.#texts = new Map(texts)
    this.#project = new Project(cwd, this.#texts)
    this.#isWhole = isWhole
  }

  #module = (file: string) => this.#project.module(file, this.#texts.get(file) ?? "")

  /** Takes each schema nobody reads out, with its type read from the fields, or says in the source who reads it. */
  settle(converted: readonly Converted[]): Map<string, string> {
    const before = new Map(this.#texts)
    for (const each of converted) this.#one(each)
    return new Map([...this.#texts].filter(([file, text]) => before.get(file) !== text))
  }

  /** The local name each file has for an export of `home`, straight from it or through a file that passes it on. */
  #localNames(home: { file: string; name: string }): Map<string, string> {
    const at = heldAt(this.#module(home.file), home.name)
    const found = new Map([[home.file, home.name]])
    for (const [file, text] of this.#texts) {
      if (file === home.file || !text.includes(home.name)) continue
      const module = this.#module(file)
      for (const [local, { imported }] of module.imports) {
        if (imported !== home.name) continue
        const held = this.#project.named(module, local)
        const own = module.imports.get(local)
        const isDirect = own !== undefined && this.#project.fileOf(file, own.from) === home.file
        if (isDirect || (held?.module.file === home.file && at !== undefined && within(at, held.span.start)))
          found.set(file, local)
      }
    }
    return found
  }

  #one(each: Converted) {
    const { home } = each
    if (heldAt(this.#module(home.file), home.name) === undefined) return
    const locals = this.#localNames(home)
    const inferred: Found[] = []
    const readers: Found[] = []
    const types = new Set<string>()
    for (const [file, local] of locals) {
      const module = this.#module(file)
      const own = file === home.file ? heldAt(module, home.name) : undefined
      const typeOf = [
        ...module.code.matchAll(new RegExp(`[\\w$]+\\.(?:infer|output)<\\s*typeof\\s+${escaped(local)}\\s*>`, "gu")),
      ]
      const spans = typeOf.map(({ index, 0: text }) => ({ file, start: index, end: index + text.length }))
      inferred.push(...spans)
      for (const { name, start, end } of declarations(module))
        if (
          spans.some((span) => span.start >= start && span.end === end) &&
          /^\s*(?:export\s+)?type\b/u.test(module.code.slice(start))
        )
          types.add(name)
      const imports = importSites(module)
      for (const { index } of module.code.matchAll(new RegExp(word(local), "gu")))
        if (![...(own === undefined ? [] : [own]), ...spans, ...imports].some((span) => within(span, index)))
          readers.push({ file, start: index, end: index + local.length })
    }
    const isShared = [...this.#texts].some(
      ([file, text]) =>
        file !== home.file &&
        [...text.matchAll(/\bexport\s+(?:type\s+)?(\*|\{[^}]*\})\s*from\s*["']([^"'\n]+)["']/gu)].some(
          ([, list = "", from = ""]) =>
            (list === "*" || new RegExp(word(home.name), "u").test(list)) &&
            this.#project.fileOf(file, from) === home.file,
        ),
    )
    const module = this.#module(home.file)
    const schemaText = this.#reached(home.file, heldAt(module, home.name)!)
    const beyond = beyondFields.exec(schemaText)?.[1]
    if (readers.length > 0) return this.#say(home, this.#readBy(each, readers))
    if (beyond !== undefined)
      return this.#say(
        home,
        `it has a \`${beyond}\`, which no field says: move it to a field's \`schema\` or \`validate\`, or to the definition's \`check\`, if a form needs it.`,
      )
    const stripped = this.#serviceUntyped(each, types)
    const definition = heldAt(readModule(this.#project, each.file, stripped), each.resource)
    if (definition === undefined) return
    const own = this.#reached(each.file, definition, stripped)
    const circular = [...types].find((name) => new RegExp(word(name), "u").test(own))
    const isInside = new RegExp(`typeof\\s+${escaped(each.schema)}\\b`, "u").test(own)
    if (circular !== undefined || isInside)
      return this.#say(
        home,
        `the definition of \`${each.resource}\` reads ${circular === undefined ? "its type" : `\`${circular}\``}, which can't come from the fields while it does. Take it out of there, then write it as \`Row<typeof ${each.resource}>\` and delete the schema.`,
      )
    const exported = /^\s*export\b/u.test(
      module.code.slice(module.code.lastIndexOf("\n", heldAt(module, home.name)!.start) + 1),
    )
    this.#apply(each, home, { inferred, stripped, removes: !exported || (this.#isWhole && !isShared) })
  }

  #apply(
    { file, resource }: Converted,
    home: { file: string; name: string },
    { inferred, stripped, removes }: { inferred: readonly Found[]; stripped: string; removes: boolean },
  ) {
    const files = new Set([file, home.file, ...inferred.map((each) => each.file)])
    for (const each of files) {
      const before = this.#texts.get(each) ?? ""
      const wanted: Wanted[] = []
      const module = this.#module(each)
      const row =
        new RegExp(`${word("Row")}`, "u").test(module.code) && module.imports.get("Row")?.from !== sdk
          ? "RecordRow"
          : "Row"
      const types = inferred.filter((found) => found.file === each)
      if (types.length > 0) {
        wanted.push({ name: "Row", from: sdk, type: true, ...(row === "Row" ? {} : { alias: row }) })
        if (each !== file) wanted.push({ name: resource, from: pathBetween(this.#module(each), file), type: true })
      }
      // Spec: the service's types go from the text whose type names are still the old ones, so it's edited first.
      const base = each === file ? stripped : before
      const at = readCode(base)
      const names = new RegExp(
        `[\\w$]+\\.(?:infer|output)<\\s*typeof\\s+(?:${types
          .map(({ start, end }) => /typeof\s+([\w$]+)/u.exec(before.slice(start, end))?.[1] ?? "")
          .map(escaped)
          .join("|")})\\s*>`,
        "gu",
      )
      const typed: Edit[] =
        types.length === 0
          ? []
          : [...at.code.matchAll(names)].map(({ index, 0: text }) => ({
              start: index,
              end: index + text.length,
              text: `${row}<typeof ${resource}>`,
            }))
      let text = applyEdits(base, typed)
      if (each === home.file && removes) {
        const source = readCode(text)
        const gone = declarations(source).find(({ name }) => name === home.name)
        if (gone !== undefined) text = applyEdits(text, [declarationRemoved(source, gone)])
      }
      this.#texts.set(each, settleImports(withoutOrphans(text, before), before, wanted))
    }
  }

  /** The definition's file without the record's type in the call that makes its service: the fields give it. */
  #serviceUntyped({ file, resource }: Converted, types: ReadonlySet<string>): string {
    const module = this.#module(file)
    const at = heldAt(module, resource)
    if (at === undefined || types.size === 0) return module.text
    const code = module.code.slice(at.start, at.end)
    const service = code.search(/\bservice\s*:/u)
    if (service === -1) return module.text
    const names = new RegExp([...types].map(word).join("|"), "u")
    const generics = /(?<=[\w$])<(?:[^<>()]|<[^<>]*>)*>(?=\s*\()/gu
    generics.lastIndex = service
    const first = generics.exec(code)
    // Spec: the service's own call is on its line or the next; any other generic of the definition stays.
    if (first === null || !names.test(first[0]) || /,\s*\n/u.test(code.slice(service, first.index))) return module.text
    const start = at.start + first.index
    return `${module.text.slice(0, start)}${module.text.slice(start + first[0].length)}`
  }

  /** The code of an expression and of the project's own constants and functions it names, one through the other. */
  #reached(file: string, span: Span, text?: string): string {
    const seen = new Set<string>()
    const parts: string[] = []
    const visit = (module: Module, at: Span) => {
      const mark = `${module.file}#${String(at.start)}`
      if (seen.has(mark)) return
      seen.add(mark)
      const code = module.code.slice(at.start, at.end)
      parts.push(code)
      for (const name of new Set(code.match(/(?<![\w$.])[A-Za-z_$][\w$]*/gu))) {
        const own = heldAt(module, name)
        if (own !== undefined) visit(module, own)
        const imported = own === undefined ? module.imports.get(name) : undefined
        const from = imported === undefined ? undefined : this.#project.fileOf(module.file, imported.from)
        if (imported === undefined || from === undefined || !this.#texts.has(from)) continue
        const other = this.#module(from)
        const held = heldAt(other, imported.imported)
        if (held !== undefined) visit(other, held)
      }
    }
    visit(text === undefined ? this.#module(file) : readModule(this.#project, file, text), span)
    return parts.join("\n")
  }

  #readBy({ file, resource, schema }: Converted, readers: readonly Found[]): string {
    const own = this.#module(file)
    const definition = heldAt(own, resource)
    const inService = readers.some(
      (each) =>
        each.file === file &&
        definition !== undefined &&
        within(definition, each.start) &&
        !own.code.slice(each.start).startsWith(`${schema}.shape`),
    )
    const names = readers.flatMap(({ file: from, start }) => {
      const module = this.#module(from)
      if (from === file && definition !== undefined && within(definition, start))
        return inService ? [] : [`\`${resource}\``]
      const holder = [...module.declared.filter((each) => each.scope.start === 0), ...functions(module)].find((each) =>
        within(each, start),
      )
      const path = relative(this.#project.cwd, from).replaceAll("\\", "/")
      return [`${holder === undefined ? "" : `\`${holder.name}\` in `}${path}`]
    })
    const others = [...new Set(names.filter((name) => !testFile.test(name)))]
    const tests = names.some((name) => testFile.test(name)) ? ["tests"] : []
    const listed = [
      ...others.slice(0, 3),
      ...(others.length > 3 ? [`${String(others.length - 3)} more`] : []),
      ...tests,
    ]
    return [
      ...(inService
        ? [
            `the service of \`${resource}\` checks what the backend answers with it, and no field does. To keep it for that, write \`${keptMark}\` under this comment; or take it out of there.`,
          ]
        : []),
      ...(listed.length > 0 ? [`${inService ? "It's also read by" : "it's still read by"} ${listed.join(", ")}.`] : []),
      `Once nothing reads it, its type is \`Row<typeof ${resource}>\` and the schema can go.`,
    ].join(" ")
  }

  #say({ file, name }: { file: string; name: string }, message: string) {
    const module = this.#module(file)
    const at = declarations(module).find((each) => each.name === name)?.start
    if (at === undefined) return
    const whole = `\`${name}\` isn't what the definition reads now: its fields are. It stays because ${message}`
    const text = applyEdits(module.text, [{ start: at, end: at, text: commented([whole]) }])
    this.#texts.set(file, text)
    const note = { line: lineAt(text, at), message: whole.replaceAll(/\s+/gu, " ") }
    const known = this.notes.get(file)
    // Spec: each note is found in the last text of its file, whose lines move as more are written above.
    const moved = (known?.notes ?? []).map((each) => ({ ...each, line: each.line + (each.line >= note.line ? 1 : 0) }))
    this.notes.set(file, { notes: [...moved, note], text })
  }
}

const readModule = (project: Project, file: string, text: string) => project.module(file, text)

const functions = (module: Module) =>
  [...module.code.matchAll(/\bfunction\s+([\w$]+)/gu)].flatMap((match) => {
    const end = module.code.indexOf("\n}", match.index)
    return end === -1 ? [] : [{ name: match[1] ?? "", start: match.index, end }]
  })

function pathBetween(module: Module, to: string): string {
  const path = relative(dirname(module.file), to).replaceAll("\\", "/")
  const extension = importSites(module).some(({ from }) => /^\..*\.tsx?$/u.test(from))
  return `${path.startsWith(".") ? "" : "./"}${extension ? path : path.replace(/\.[cm]?[jt]sx?$/u, "")}`
}
