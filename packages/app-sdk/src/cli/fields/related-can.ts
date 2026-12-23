import { relative } from "node:path"

import { Account, lost, protectedMark } from "./account.ts"
import { definitionOptions, listed, relationsIn, resourceAt, target } from "./old-resource.ts"
import { canOption } from "./options.ts"
import type { Expression } from "./project.ts"
import { chainOf, quoted, textOf } from "./syntax.ts"
import type { Options, Told } from "./terms.ts"
import type { FileWriter } from "./writer.ts"

type Column = {
  /** As its list had it: `customer.country.name`. */
  readonly name: string
  readonly options: Options
  /** The definition its first relation reads. */
  readonly related: Owner | undefined
}

type Shown = Pick<NonNullable<Told["relation"]>, "target" | "at" | "show">

type Owner = { readonly name: string; readonly at: Expression }

/** The definition a relation's function answers. */
export function ownerIn(writer: FileWriter, thunk: Expression | undefined): Owner | undefined {
  const at = thunk && target(writer.project, thunk)
  return at && { name: writer.text(at), at }
}

function ownerOf(writer: FileWriter, related: Owner | undefined, through: readonly string[]): Owner | undefined {
  const { project } = writer
  let owner = related
  for (const name of through) {
    const options = owner === undefined ? undefined : resourceAt(project, owner.at)?.options
    const thunk = options && relationsIn(project, options)?.find((each) => each.name === name)?.thunk
    owner = ownerIn(writer, thunk)
  }
  return owner
}

const fileOf = ({ project }: FileWriter, at: Expression) =>
  relative(project.cwd, project.value(at).module.file).replaceAll("\\", "/")

function rulesOver({ project }: FileWriter, at: Expression, key: string): string[] {
  const defined = definitionOptions(project, at)
  const listing = ["columns", "fields", "filters"].flatMap((name) => listed(project, defined?.get(name)) ?? [])
  const fields = defined?.get("fields")
  const field = fields && project.entries(fields)?.get(key)
  const options = field && chainOf(field.module, field.span)?.root.call?.args.at(-1)
  const all = [
    ...listing.filter((each) => each.key === key).map((each) => each.options),
    field && options && project.entries({ module: field.module, span: options }),
  ]
  const rules = all.flatMap((each) => each?.get("can") ?? []).map((can) => textOf(can.module, can.span))
  return [...new Set(rules)].filter((rule) => rule !== "true").map((rule) => rule.replaceAll(/\s+/gu, " "))
}

/** The mark for a relation whose `show` names a field with a `can` of its own, which 0.12 ignored there. */
export function shownMarks(writer: FileWriter, { target: name, at, show }: Shown): string[] {
  const rules = at === undefined ? [] : rulesOver(writer, at, show)
  if (at === undefined || rules.length === 0) return []
  return [
    `${protectedMark} \`show: ${quoted(show)}\` names a field of \`${name}\` (${fileOf(writer, at)}) with a \`can\` of its own, \`${rules.join("` and `")}\`. 0.12 ignored it here, and now whoever may not see the field reads that it's hidden. Check that you want it, or \`show\` another field.`,
  ]
}

// Spec: a permission has one place, the field of the record that has the value; a relation's `show` and `columns` follow it.
function permissionMark(writer: FileWriter, { name, related }: Omit<Column, "options">, can: Expression): string {
  const [, ...path] = name.split(".")
  const field = path.at(-1) ?? name
  const owner = ownerOf(writer, related, path.slice(0, -1))
  const told = { key: field, column: new Map([["can", can]]) }
  const rule = canOption(writer, told, new Account(writer, told)) ?? ""
  const file = owner && fileOf(writer, owner.at)
  const place =
    owner === undefined || file === undefined
      ? `the field \`${field}\` of the related resource`
      : `the field \`${field}\` of \`${owner.name}\` (${file})`
  const isOfRow = /\brow\b/u.test(writer.text(can)) ? " Its `row` is the related record there." : ""
  return `${protectedMark} \`can: ${writer.text(can)}\` protected the column \`${name}\`: write \`${rule}\` in ${place}, and every relation that shows it follows it.${isOfRow}`
}

/** The marks for what a column of a related record said, which the relation's `columns` has no place for. */
export function relatedMarks(writer: FileWriter, column: Column): string[] {
  const can = column.options.get("can")
  const where = `the column \`${column.name}\` of a relation`
  if (can === undefined || ["true", "false"].includes(writer.text(can))) return lost(writer, column.options, [], where)
  return [permissionMark(writer, column, can), ...lost(writer, column.options, ["can"], where)]
}
