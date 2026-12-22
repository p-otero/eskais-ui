import { type Options } from "./terms.ts"
import { type Expression, type Module, type Project } from "./project.ts"
import { ReadType, SchemaReader, type ReadSchema } from "./schema.ts"
import {
  arrowOf,
  bare,
  callsFrom,
  chainOf,
  elementsOf,
  membersOf,
  splitAt,
  ternaryOf,
  textOf,
  trimmed,
  type Call,
  type Member,
  type Span,
} from "./syntax.ts"
import { readType } from "./types.ts"
import { type FileWriter } from "./writer.ts"

export type OldResource = {
  readonly at: Expression
  readonly start: number
  readonly end: number
  readonly types: string | undefined
  readonly typeAt: Expression | undefined
  /** Its options, when each can be read. */
  readonly options: Options | undefined
  /** Spreads of options that hang on a condition: `...(can === undefined ? {} : { can })`. */
  readonly loose: readonly Span[]
}

export const localNames = (module: Module, exported: string) =>
  [...module.imports].filter(([, each]) => each.imported === exported && !each.type).map(([name]) => name)

export const converted = new Set(
  [
    "key schema createSchema updateSchema label columns fields filters relations can title form",
    "idempotency defaultSort id service",
  ].flatMap((names) => names.split(" ")),
)

/** The options a conditional spread may add: `...(can === undefined ? {} : { can })`; `undefined` when it can't be read. */
export function conditional(module: Module, spread: Span): Member[] | undefined {
  const value = bare(module, { start: spread.start + 3, end: spread.end })
  const choice = ternaryOf(module, value)
  const [, given] = splitAt(module, value, "&&")
  const branches = choice === undefined ? (given === undefined ? [] : [given]) : [choice.yes, choice.no]
  const members = branches.map((branch) => membersOf(module, branch))
  if (branches.length === 0 || members.includes(undefined)) return undefined
  const all = members.flatMap((each) => each ?? [])
  return all.every(({ key }) => key !== undefined && (key === "can" || !converted.has(key))) ? all : undefined
}

/** The definitions of `module` still written with their lists. */
export function oldResources(project: Project, module: Module): OldResource[] {
  return localNames(module, "defineResource").flatMap((name) =>
    [...module.code.matchAll(new RegExp(`(?<![\\w$.])${name}(?=\\s*[<(])`, "gu"))].flatMap((match) => {
      const { calls, end } = callsFrom(module, match.index)
      const last: Call | undefined = calls.at(-1)
      const only = last?.args[0]
      if (last === undefined || only === undefined || last.args.length !== 1) return []
      const at = { module, span: only }
      const typed = calls[0]?.types
      const loose: Span[] = []
      const options = membersOf(module, only) === undefined ? undefined : project.entries(at, loose)
      return [
        {
          at,
          start: match.index,
          end,
          types: typed === undefined ? undefined : textOf(module, typed),
          typeAt: typed === undefined ? undefined : { module, span: typed },
          options: loose.every((spread) => conditional(module, spread) !== undefined) ? options : undefined,
          loose,
        },
      ]
    }),
  )
}

export type NamedResource = {
  readonly name: string
  readonly module: Module
  readonly old: OldResource
  readonly key: string | undefined
}

/** The definition a name stands for, when it's still written with its lists. */
export function resourceAt(project: Project, expression: Expression): OldResource | undefined {
  const { module, span } = project.value(expression)
  return oldResources(project, module).find((each) => each.start === span.start)
}

/** The options of the definition a name stands for, with its old lists or with its fields. */
export function definitionOptions(project: Project, at: Expression): Options | undefined {
  const old = resourceAt(project, at)
  if (old !== undefined) return old.options
  const { module, span } = project.value(at)
  const chain = chainOf(module, span)
  if (chain === undefined || !localNames(module, "defineResource").includes(chain.root.name)) return undefined
  const given = (chain.steps.at(-1) ?? chain.root).call?.args[1]
  return given && project.entries({ module, span: given }, [])
}

export function target(project: Project, thunk: Expression): Expression | undefined {
  const arrow = arrowOf(thunk.module, thunk.span)
  return arrow === undefined ? undefined : { module: thunk.module, span: arrow.body }
}

/** The field a resource's `title` reads: `(row) => row.name` is "name". */
export function titleField(project: Project, thunk: Expression): string | undefined {
  const at = target(project, thunk)
  return titleOf(project, at && definitionOptions(project, at))
}

export function titleOf(project: Project, options: Options | undefined): string | undefined {
  const title = options?.get("title")
  const schema = options?.get("schema")
  if (options !== undefined && title === undefined)
    return firstText(schema === undefined ? undefined : new SchemaReader(project).read(schema).properties)
  const arrow = title === undefined ? undefined : arrowOf(title.module, title.span)
  return arrow === undefined || title === undefined
    ? undefined
    : /^[\w$]+\??\.([\w$]+)$/u.exec(textOf(title.module, arrow.body))?.[1]
}

/** What 0.12 titled a record with when nothing said: its first text. */
export const firstText = (properties: ReadonlyMap<string, ReadSchema> | undefined) =>
  [...(properties ?? [])].find(
    ([name, read]) => name !== "id" && read.type === ReadType.string && read.format === undefined,
  )?.[0]

/** The definitions of a list: each one's options, by its key, in order, with its group. */
export function listed(
  project: Project,
  list: Expression | undefined,
): { key: string; options: Options; group?: Options }[] | undefined {
  if (list === undefined) return []
  const at = project.value(list)
  const items = elementsOf(at.module, at.span)
  if (items === undefined) return undefined
  const found: { key: string; options: Options; group?: Options }[] = []
  for (const span of items) {
    if (at.module.text.startsWith("...", span.start)) {
      const spread = listed(project, { module: at.module, span: { start: span.start + 3, end: span.end } })
      if (spread === undefined) return undefined
      found.push(...spread)
      continue
    }
    const options = project.entries({ module: at.module, span })
    if (options === undefined) return undefined
    if (options.has("group")) {
      const inside = listed(project, options.get("fields"))
      if (inside === undefined) return undefined
      found.push(...inside.map((each) => ({ ...each, group: options })))
      continue
    }
    const key = options.get("key")
    const text = key === undefined ? undefined : project.string(key)
    if (text === undefined) return undefined
    found.push({ key: text, options })
  }
  return found
}

export const snapshotOption = "snapshot"

export type Relation = {
  name: string
  kind: string
  thunk: Expression | undefined
  options: Options | undefined
  at: Expression
  key: string | undefined
  /** Options that hang on a condition, which no field says. */
  loose: readonly string[]
  optionsAt: Span | undefined
}

export function relationsIn(project: Project, options: Options): Relation[] | undefined {
  const given = options.get("relations")
  if (given === undefined) return []
  const entries = project.entries(given)
  if (entries === undefined) return undefined
  return [...entries].map(([name, held]) => {
    const at = project.value(held)
    const call = chainOf(at.module, at.span)?.root
    const [first, second] = call?.call?.args ?? []
    const loose: Span[] = []
    const own = second === undefined ? undefined : project.entries({ module: at.module, span: second }, loose)
    const key = own?.get("key")
    return {
      name,
      kind: call?.name ?? "",
      thunk: first === undefined ? undefined : { module: at.module, span: first },
      options: own,
      at,
      key: key === undefined ? undefined : project.string(key),
      // Spec: `snapshot` said what the row already had, which a relation finds by itself now.
      loose: loose
        .filter((spread) => conditional(at.module, spread)?.every((member) => member.key === snapshotOption) !== true)
        .map((spread) => textOf(at.module, spread)),
      optionsAt: second,
    }
  })
}

export function service(writer: FileWriter, options: Options): boolean {
  const at = options.get("service")
  if (at === undefined) return false
  const { module, span } = writer.project.value(at)
  return chainOf(module, span)?.root.name === "readOnlyService"
}

export function listedSorts(project: Project, sorts: Expression | undefined): string[] | undefined {
  if (sorts === undefined) return undefined
  const at = project.value(sorts)
  return elementsOf(at.module, at.span)?.flatMap((span) => {
    const field = project.entries({ module: at.module, span })?.get("field")
    return field === undefined ? [] : (project.string(field) ?? [])
  })
}

/** What the service filters by, from its type: `larkfieldService<Order, OrderFilter>(…)`. Code may ask for more than the list shows. */
export function filterType(writer: FileWriter, options: Options): ReadonlyMap<string, ReadSchema> | undefined {
  const at = options.get("service")
  if (at === undefined) return undefined
  const { module, span } = writer.project.value(at)
  for (const match of textOf(module, span).matchAll(/[\w$]+(?=<)/gu)) {
    const types = callsFrom(module, span.start + match.index).calls[0]?.types
    const second = types === undefined ? undefined : splitAt(module, types, ",")[1]
    if (second !== undefined) return readType(writer.reader, { module, span: trimmed(module, second) }).properties
  }
  return undefined
}

/** The name a loaded record has in the row: its key without the `Id`, unless a field is called that. */
export function loadedName(key: string, isField: (name: string) => boolean): string {
  const [, plain] = /^(.+?)(?:_ids?|Ids?)$/u.exec(key) ?? []
  return plain === undefined || isField(plain) ? `${key}_record` : plain
}

export type Index = ReadonlyMap<string, NamedResource>

const singular = (key: string) => key.replace(/ies$/u, "y").replace(/(?<=s|x|ch|sh)es$|s$/u, "")

/** The app's definitions by the name a record has for one of them: `customer` for `customers`. */
export function indexResources(project: Project, files: readonly string[]): Index {
  const index = new Map<string, NamedResource>()
  for (const file of files) {
    const module = project.module(file)
    if (!module.code.includes("defineResource")) continue
    for (const old of oldResources(project, module)) {
      const held = module.declared.find((each) => each.scope.start === 0 && each.value.start === old.start)
      const keyAt = old.options?.get("key")
      const key = keyAt === undefined ? undefined : project.string(keyAt)
      if (held === undefined || key === undefined) continue
      for (const name of new Set([singular(key), singular(held.name)]))
        if (!index.has(name)) index.set(name, { name: held.name, module, old, key })
    }
  }
  return index
}

/** 0.12's functions that declare a relation. */
export const RelationMaker = {
  belongsTo: "belongsTo",
  manyToMany: "manyToMany",
  embeds: "embeds",
  hasMany: "hasMany",
} as const
