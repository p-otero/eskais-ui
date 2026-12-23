import { innerFields, lost } from "./account.ts"
import { childFields } from "./draft.ts"
import {
  RelationMaker,
  listed,
  resourceAt,
  snapshotOption,
  target,
  titleField,
  type Index,
  type Relation,
} from "./old-resource.ts"
import { ReadType } from "./schema.ts"
import { textOf } from "./syntax.ts"
import type { Options, Told } from "./terms.ts"
import type { FileWriter } from "./writer.ts"

type Lists = readonly { readonly key: string; readonly options: Options }[]

type Telling = { -readonly [K in keyof Told]: Told[K] }

// Spec: what `relation` says of a related record; the key is the field's own.
const relationOptions = new Set(["key", "create", "denied", snapshotOption])

function rowsText(
  { writer, index }: { writer: FileWriter; index: Index },
  relation: Relation,
  field: Options,
): string | undefined {
  const { project, reader } = writer
  const { at, thunk, optionsAt } = relation
  const asked = innerFields(writer, field)
  const named = thunk === undefined ? undefined : project.string(thunk)
  const held = thunk === undefined ? undefined : target(project, thunk)
  const options =
    named === undefined
      ? held && resourceAt(project, held)?.options
      : [...index.values()].find((each) => each.key === named)?.old.options
  const schemaAt = options?.get("createSchema") ?? options?.get("schema")
  const own = listed(project, options?.get("fields"))
  if (asked === undefined || own === undefined || schemaAt === undefined || optionsAt === undefined) return undefined
  const key = options?.get("key")
  const fields = asked.map((each) => ({
    key: each.key,
    options: new Map([...(own.find((given) => given.key === each.key)?.options ?? []), ...each.options]),
  }))
  if (fields.some((each) => [...each.options.values()].some((found) => !writer.portable(found)))) return undefined
  const schema = reader.read(schemaAt)
  if (!fields.every((each) => schema.properties?.has(each.key) === true)) return undefined
  const place = key === undefined ? undefined : `resources.${project.string(key) ?? ""}`
  const rows = childFields(writer, schema, place, { fields, only: fields.map((each) => each.key) })
  if (rows === undefined) return undefined
  const before = textOf(at.module, { start: at.span.start, end: optionsAt.end - 1 }).trimEnd()
  const label = field.get("label")
  const more = [
    ...(label === undefined ? [] : [`label: ${writer.label(label)}`]),
    `fields: ${rows.fields}`,
    ...rows.rules,
  ]
  return `${before}${/[{,]$/u.test(before) ? "" : ","} ${more.join(", ")} ${textOf(at.module, { start: optionsAt.end - 1, end: at.span.end })}`
}

/**
 * What each relation of a definition says of the key it's read by, or of the lines and groups it holds. Answers the
 * `hasMany` that took the fields their rows are edited with.
 */
export function tellRelations({
  writer,
  relations,
  columns,
  fields,
  index,
  catalog,
  todos,
  tell,
  related,
}: {
  writer: FileWriter
  relations: readonly Relation[]
  columns: Lists
  fields: Lists
  index: Index
  catalog: string | undefined
  todos: string[]
  tell: (name: string) => Telling
  related: string[]
}): ReadonlySet<string> {
  const { project, reader } = writer
  const inlineRows = new Set<string>()
  for (const relation of relations) {
    const { name, kind, thunk } = relation
    if (kind === RelationMaker.hasMany) {
      const field = fields.find((each) => each.key === name)?.options
      const rows = field?.has("fields") === true ? rowsText({ writer, index }, relation, field) : undefined
      related.push(`${name}: ${rows ?? writer.text(relation.at)}`)
      if (rows !== undefined) {
        inlineRows.add(name)
        todos.push(...lost(writer, field, ["label", "fields"], `the form's \`${name}\``))
      }
      continue
    }
    if (kind === RelationMaker.embeds && thunk !== undefined) {
      const schema = reader.read(thunk)
      const list = schema.type === ReadType.array
      const shown = listed(project, relation.options?.get("columns"))
      const edited = innerFields(writer, fields.find((each) => each.key === name)?.options)
      const children =
        shown === undefined || edited === undefined
          ? undefined
          : childFields(writer, list ? schema.item : schema, catalog, { columns: shown, fields: edited })
      todos.push(...lost(writer, relation.options, children === undefined ? [] : ["columns"], `\`${name}\``))
      if (relation.loose.length > 0)
        todos.push(`\`${relation.loose.join(", ").replaceAll(/\s+/gu, " ")}\` has no option in \`${name}\`.`)
      if (children === undefined)
        todos.push(
          `the fields of \`${name}\` can't be read from \`${writer.text(thunk)}\`: declare them with \`lines\` or \`group\`.`,
        )
      else tell(name).children = { list, ...children }
      continue
    }
    if (relation.key === undefined || thunk === undefined || !["belongsTo", "manyToMany"].includes(kind)) {
      todos.push(
        `the relation \`${name}: ${writer.text(relation.at)}\` can't be read: declare it with \`relation(() => r, { show })\`.`,
      )
      continue
    }
    const pathsIn = (lists: Lists) =>
      lists.flatMap((each) => (each.key.startsWith(`${name}.`) ? [each.key.slice(name.length + 1)] : []))
    const asked = pathsIn([...columns, ...fields]).filter((each) => !each.includes("."))
    const title = titleField(project, thunk)
    const isNamed =
      title !== undefined &&
      (asked.includes(title) || [...columns, ...fields].some((each) => each.key === name || each.key === relation.key))
    const show = isNamed ? title : (asked[0] ?? title)
    const multiple = kind === RelationMaker.manyToMany
    const more = multiple ? [] : [...new Set(pathsIn(columns))].filter((each) => each !== show)
    if (show === undefined)
      todos.push(`\`show\` of \`${relation.key}\` is a guess: name the field of the related record people read.`)
    const extra = ["create", "denied"].flatMap((option) => {
      const found = relation.options?.get(option)
      return found === undefined ? [] : [`${option}: ${writer.text(found)}`]
    })
    const unsaid = [
      ...[...(relation.options ?? [])].flatMap(([option, found]) =>
        relationOptions.has(option) ? [] : [`${option}: ${writer.text(found)}`],
      ),
      ...relation.loose,
    ]
    if (unsaid.length > 0)
      todos.push(
        `the relation \`${name}\` had \`${unsaid.join(", ").replaceAll(/\s+/gu, " ")}\`, which no field says: with \`load\` its records are read apart, and without it the row brings them.`,
      )
    const at = target(project, thunk)
    tell(relation.key).relation = {
      target: writer.text(at ?? thunk),
      at,
      show: show ?? "name",
      load: true,
      multiple,
      extra,
      columns: more,
    }
  }
  return inlineRows
}
