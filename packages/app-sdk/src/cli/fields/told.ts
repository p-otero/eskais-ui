import { askable, canByVerb } from "./can.ts"
import { sharedCan } from "./shared-can.ts"
import { FieldFunction, FileWriter, literalAt } from "./writer.ts"
import { isScalar } from "./children.ts"
import { tellRelations } from "./told-relations.ts"
import { quoted } from "./syntax.ts"
import { type Expression } from "./project.ts"
import { readType } from "./types.ts"
import { ReadType, type ReadSchema } from "./schema.ts"
import { computedDraft, computedField, type Computed } from "./computed.ts"
import { callText } from "./call-text.ts"
import { commented, draftField } from "./draft.ts"
import { noRules, type Options, type Told } from "./terms.ts"
import { lost, protectedMark } from "./account.ts"
import { ownerIn, relatedMarks } from "./related-can.ts"
import {
  RelationMaker,
  filterType,
  listed,
  listedSorts,
  relationsIn,
  service,
  target,
  loadedName,
  titleField,
  titleOf,
  type Index,
  type OldResource,
} from "./old-resource.ts"
export const writerTrue = (writer: FileWriter, found: Expression | undefined) =>
  found !== undefined && writer.text(found) === "true"

const filterFunctions: Partial<Record<ReadType, FieldFunction>> = {
  string: FieldFunction.text,
  number: FieldFunction.number,
  boolean: FieldFunction.flag,
}

const memberName = (name: string) => (/^[\w$]+$/u.test(name) ? name : quoted(name))

// Spec: a partial body's `optional` is how an edit leaves a value alone, not another rule.
const sameRules = (writer: FileWriter, a: ReadSchema, b: ReadSchema) => {
  const text = ({ at }: ReadSchema) => writer.text(at).replaceAll(/\s+|\.optional\(\)/gu, "")
  return text(a) === text(b)
}

type Telling = { -readonly [K in keyof Told]: Told[K] }

/** A definition as its lists had it, by key. */
export type Gathered = {
  readonly options: Options
  readonly keyText: string
  readonly key: string | undefined
  readonly todos: string[]
  readonly schemaAt: Expression | undefined
  readonly record: ReadSchema | undefined
  readonly creates: ReadonlyMap<string, ReadSchema> | undefined
  readonly updates: ReadonlyMap<string, ReadSchema> | undefined
  readonly tellings: ReadonlyMap<string, Telling>
  readonly tell: (name: string) => Telling
  /** The record's own key behind a column's or a field's: `customerId` for `customer.name`. */
  readonly place: (name: string) => string | undefined
  /** The columns worked out from the row, by key. */
  readonly computed: ReadonlyMap<string, Computed>
  /** Filters that aren't fields. */
  readonly apart: readonly string[]
  readonly related: readonly string[]
  readonly groups: ReadonlyMap<Options, readonly string[]>
  /** Columns the list starts without. */
  readonly optional: ReadonlySet<string>
  readonly allColumns: readonly string[]
  readonly allFields: readonly string[]
  readonly audited: ReadonlySet<string>
  readonly readOnly: boolean
  /** The name each loaded record has in the row, by its relation's. */
  readonly loaded: ReadonlyMap<string, string>
  /** Neither a create nor an edit is offered. */
  readonly unwritten: boolean
  readonly verbs: readonly string[] | undefined
  /** `can` as a function of its own, to write above the definition. */
  readonly hoisted: string | undefined
  readonly sorts: Expression | undefined
  readonly sorted: readonly string[] | undefined
}

/** What a definition's lists said of each key; or why they can't be read. */
export function gather(writer: FileWriter, old: OldResource, index: Index): Gathered | { left: string } {
  const { project, reader, words } = writer
  const { options } = old
  if (options === undefined)
    return {
      left: "its options aren't an object literal this can read: write it as `defineResource(key, { fields })`.",
    }
  if ([...options.values()].some((value) => value.module !== writer.module))
    return { left: "it spreads options of another file: write them here and migrate again." }
  const keyAt = options.get("key")
  const keyText = keyAt === undefined ? "" : writer.text(keyAt)
  const key = keyAt === undefined ? undefined : project.string(keyAt)
  const catalog = key === undefined ? undefined : `resources.${key}`
  const columns = listed(project, options.get("columns"))
  const fields = listed(project, options.get("fields"))
  const filters = listed(project, options.get("filters"))
  const relations = relationsIn(project, options)
  if (columns === undefined || fields === undefined || filters === undefined || relations === undefined)
    return { left: "its columns, fields, filters or relations are computed: list them as literals and migrate again." }

  const todos: string[] = []
  const schemaAt = options.get("schema")
  const typed = old.typeAt === undefined ? undefined : readType(reader, old.typeAt)
  const written = schemaAt === undefined ? undefined : reader.read(schemaAt)
  const unread = written !== undefined && written.properties === undefined && typed?.properties !== undefined
  const record = written === undefined || unread ? typed : written
  if (unread)
    todos.push(
      "its schema can't be read here, so the fields come from the record's type: say in each one the format, the limits and the label the schema gave.",
    )
  const properties = record?.properties
  const readInput = (name: string) => {
    const found = options.get(name)
    const read = found === undefined ? undefined : reader.read(found)
    if (found !== undefined && read?.properties === undefined)
      todos.push(
        `\`${name}: ${writer.text(found)}\` can't be read here: its rules go in each field's options, or in \`check\`.`,
      )
    else if (read?.refined === true) todos.push(`the rules over several fields of \`${name}\` go in \`check\`.`)
    return read?.properties
  }
  const creates = readInput("createSchema")
  const updates = readInput("updateSchema")
  for (const [name, read] of updates ?? []) {
    const first = creates?.get(name)
    if (first !== undefined && !sameRules(writer, first, read))
      todos.push(
        `an edit checked \`${name}\` with \`${writer.text(read.at).replaceAll(/\s+/gu, " ")}\` and a create with another rule, which is the one here: say the difference in \`check\`.`,
      )
  }

  const tellings = new Map<string, Telling>()
  const computed = new Map<string, Computed>()
  const apart: string[] = []
  const related: string[] = []
  const tell = (name: string) => {
    const found = tellings.get(name) ?? {
      key: name,
      read: properties?.get(name),
      input: creates?.get(name) ?? updates?.get(name),
    }
    tellings.set(name, found)
    return found
  }
  const relationKey = (name: string) =>
    relations.find((each) => each.name === name && ["belongsTo", "manyToMany"].includes(each.kind))?.key
  const inlineRows = tellRelations({ writer, relations, columns, fields, index, catalog, todos, tell, related })

  const place = (name: string): string | undefined => {
    const [head = "", ...rest] = name.split(".")
    const own = relationKey(head)
    if (own !== undefined) return rest.length > 1 ? undefined : own
    if (relations.some((each) => each.name === head && each.kind === RelationMaker.hasMany)) return undefined
    return rest.length === 0 ? name : undefined
  }

  const sorts = options.get("defaultSort")
  const sorted = listedSorts(project, sorts)
  const visible: string[] = []
  const optional = new Set<string>()
  for (const { key: name, options: column } of columns) {
    const value = column.get("value")
    if (value !== undefined) {
      const given = new Map([...column].filter(([each]) => each !== "value"))
      // Spec: 0.12 sorted the loaded page by any column with a `value`.
      if (!given.has("sortable")) given.set("sortable", literalAt(writer, "true"))
      const draft = computedDraft(
        writer,
        { key: name, column: given },
        writerTrue(writer, column.get("hidden")),
        catalog,
      )
      compute(name, { draft, value: writer.text(value), column: given })
      continue
    }
    if (inRelation(name)) {
      const thunk = relations.find((each) => each.name === name.split(".")[0])?.thunk
      todos.push(...relatedMarks(writer, { name, options: column, related: ownerIn(writer, thunk) }))
      continue
    }
    const own = place(name) ?? nested(name, column)
    if (own === undefined) continue
    const told = tell(own)
    if (told.column === undefined) {
      told.column = column
      if (writerTrue(writer, column.get("hidden"))) optional.add(own)
      visible.push(own)
    } else
      todos.push(
        `the column \`${name}\` shows the same field as another: a relation shows one of its fields.`,
        ...lost(writer, column, [], `the column \`${name}\``),
      )
  }

  function compute(name: string, worked: Computed) {
    const own = properties?.has(name) === true ? `${name}Shown` : name
    computed.set(own, computedField(writer, own, worked, { name, isFirstSort: sorted?.includes(name) === true }))
    visible.push(own)
  }

  function inRelation(name: string): boolean {
    const [head = "", ...rest] = name.split(".")
    const own = relationKey(head)
    return own !== undefined && tell(own).relation?.columns?.includes(rest.join(".")) === true
  }

  function nested(name: string, column: Options): string | undefined {
    const [head = "", ...rest] = name.split(".")
    if (rest.length === 0) return name
    const object = properties?.get(head)
    const found = object?.properties?.has("id") === true ? index.get(head) : undefined
    const local = found === undefined ? undefined : writer.resource(found)
    if (found !== undefined && local !== undefined) {
      const told = tell(head)
      const path = rest.join(".")
      const title = titleOf(project, found.old.options)
      const carried = title !== undefined && object?.properties?.has(title) === true ? title : undefined
      const show = told.relation?.show ?? (rest.length === 1 ? path : carried)
      if (show !== undefined) {
        const { columns: more = [] } = told.relation ?? {}
        const isShown = path === show
        told.relation = {
          target: local,
          at: { module: found.module, span: { start: found.old.start, end: found.old.end } },
          show,
          load: false,
          columns: isShown || more.includes(path) ? more : [...more, path],
        }
        if (isShown) return head
        const { start, end } = found.old
        const at = { module: found.module, span: { start, end } }
        todos.push(...relatedMarks(writer, { name, options: column, related: { name: local, at } }))
        return undefined
      }
    }
    const id = `${head}${rest.map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join("")}`
    const reached = rest.reduce<ReadSchema | undefined>((read, part) => read?.properties?.get(part), object)
    if (reached === undefined) {
      todos.push(
        `the column \`${name}\` reads through a relation this can't follow: name it in the \`columns\` of the \`relation\` it goes through, or show it with \`computed\`.`,
        ...lost(writer, column, [], `the column \`${name}\``),
      )
      return undefined
    }
    const isSorted = sorted?.includes(name) === true || writerTrue(writer, column.get("sortable"))
    // Spec: the server sorted by its path, which a computed field says by name.
    const given: Options = isSorted ? new Map([...column, ["sortable", literalAt(writer, quoted(name))]]) : column
    const draft = computedDraft(
      writer,
      { key: id, column: given, read: reached },
      writerTrue(writer, column.get("hidden")),
      undefined,
    )
    const worded = words.find(writer.module, `resources.${key ?? ""}.fields.${name}`)
    const label = column.has("label") || worded === undefined ? [] : [`label: ${quoted(worded)}`]
    const path = name.split(".").join(object?.optional === true || object?.nullable === true ? "?." : ".")
    const call = { ...draft.call, options: [...label, ...draft.call.options] }
    compute(id, { draft: { ...draft, call }, value: `(row) => row.${path}`, column: given })
    return undefined
  }

  const formKeys: string[] = []
  const groups = new Map<Options, string[]>()
  for (const { key: name, options: field, group } of fields) {
    const own = place(name)
    if (own === undefined) {
      if (!relations.some((each) => each.name === name))
        todos.push(
          `the form's field \`${name}\` isn't one of the record's: declare the \`group\` or the \`relation\` that holds it.`,
          ...lost(writer, field, [], `the form's \`${name}\``),
        )
      else if (field.size > 1 && !inlineRows.has(name))
        todos.push(
          `the form gave \`${name}\` options of its own: its rows are edited with the fields of their own resource.`,
          ...lost(writer, field, [], `the form's \`${name}\``),
        )
      continue
    }
    const told = tell(own)
    if (told.field !== undefined) todos.push(...lost(writer, field, [], `a second form field over \`${own}\``))
    else told.field = field
    const resource = field.get("resource")
    if (resource !== undefined && told.relation === undefined) relate(told, resource)
    formKeys.push(own)
    if (group !== undefined) groups.set(group, [...(groups.get(group) ?? []), own])
  }

  function relate(told: { relation?: Told["relation"]; read?: ReadSchema | undefined }, resource: Expression) {
    const show = titleField(project, resource)
    if (show === undefined)
      todos.push("`show` of a relation is a guess: name the field of the related record people read.")
    const at = target(project, resource)
    told.relation = {
      target: writer.text(at ?? resource),
      at,
      show: show ?? "name",
      load: true,
      multiple: told.read?.type === ReadType.array,
    }
  }

  const readOnly = service(writer, options)
  const asks = askable(writer, options, readOnly)
  const can = options.get("can")
  const byVerb = can === undefined ? [] : canByVerb(project, can, asks)
  const shared = can === undefined || byVerb !== undefined ? undefined : sharedCan(writer, old, can, { asks, key })
  const verbs = byVerb ?? shared?.verbs
  if (can !== undefined && verbs === undefined)
    todos.push(
      `${protectedMark} \`can\` is an object by verb now: write \`${writer.text(can).replaceAll(/\s+/gu, " ")}\` as \`{ create: …, update: …, remove: … }\`.`,
    )
  const unwritten = readOnly || (verbs?.includes("create: false") === true && verbs.includes("update: false"))

  const audit = options.get("audit")
  const audited = new Set(
    [...(audit === undefined ? [] : (project.entries(audit) ?? []))].flatMap(
      ([, value]) => project.string(value) ?? [],
    ),
  )
  const scalars = [...(properties ?? [])]
    .filter(([name, read]) => name !== "id" && isScalar(read))
    .map(([name]) => name)
  const derived = record?.mini === true ? [] : scalars
  const allColumns = options.has("columns") ? visible : derived
  for (const name of allColumns) if (!computed.has(name)) tell(name)
  const allFields = options.has("fields")
    ? formKeys
    : [
        ...derived.filter((name) => !audited.has(name)),
        ...relations.filter((each) => each.kind === RelationMaker.embeds).map((each) => each.name),
      ]
  for (const name of allFields) tell(name)

  for (const { key: name, options: filter } of filters) {
    const own = place(name)
    const resource = filter.get("resource")
    if (own !== undefined && (properties?.has(own) === true || tellings.has(own))) {
      const told = tell(own)
      if (resource !== undefined && told.relation === undefined) relate(told, resource)
      if (told.filter !== undefined) todos.push(...lost(writer, filter, [], `a second filter over \`${own}\``))
      else told.filter = filter
      continue
    }
    const told: { key: string; filter: Options; relation?: Told["relation"] } = { key: name, filter }
    if (resource !== undefined) relate(told, resource)
    const draft = draftField(writer, told, {
      inList: true,
      optionalColumn: false,
      inForm: true,
      readOnly: true,
      schemaStays: true,
      place: catalog,
      takes: noRules,
    })
    // Spec: a filter of its own is one already, so only how it filters is said.
    const code = callText(writer, {
      ...draft.call,
      options: draft.call.options.filter((option) => option !== "filter: true"),
    })
    apart.push(`${commented(draft.todos)}${memberName(name)}: ${code}`)
  }

  const asked = filterType(writer, options)
  for (const [name, read] of asked ?? []) {
    const relation = relations.some((each) => each.key === name)
    if (relation || filters.some((each) => each.key === name)) continue
    const fn = filterFunctions[read.type]
    if (fn === undefined)
      todos.push(
        `the service also filters by \`${name}\`, which no filter shows: declare it in \`filters\` with the function of what it holds and no label, or \`data<Type>()\`.`,
      )
    else apart.push(`${memberName(name)}: ${writer.field(fn)}()`)
  }

  for (const name of sorted ?? []) {
    const own = place(name)
    if (own !== undefined && properties?.has(own) === true) tell(own)
  }

  // Spec: an object of that name is the record's copy, which the relation reads by itself.
  const holds = (name: string) =>
    tellings.has(name) || (properties?.has(name) === true && properties.get(name)?.type !== ReadType.object)
  // Spec: a loaded record is read by its key's name, whatever its relation was called.
  const loaded = new Map(
    relations.flatMap(({ name, key: held }) =>
      held === undefined || tellings.get(held)?.relation?.load !== true
        ? []
        : [[name, loadedName(held, holds)] as const],
    ),
  )

  return {
    options,
    keyText,
    key,
    todos,
    schemaAt,
    record,
    creates,
    updates,
    tellings,
    tell,
    place,
    computed,
    apart,
    related,
    groups,
    optional,
    allColumns,
    allFields,
    audited,
    readOnly,
    loaded,
    unwritten,
    verbs,
    hoisted: shared?.before,
    sorts,
    sorted,
  }
}
