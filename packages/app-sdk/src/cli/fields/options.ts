import { type Account } from "./account.ts"
import { type Expression } from "./project.ts"
import { isTrue, nameOf } from "./pick.ts"
import { ReadType, type ReadSchema } from "./schema.ts"
import { localNames } from "./old-resource.ts"
import { arrowOf, chainOf, quoted, textOf } from "./syntax.ts"
import { OldKind, RuleName, asRow, recordName, type Placed, type Told } from "./terms.ts"
import { FieldFunction, FileWriter, reviewMark } from "./writer.ts"

export function limits(
  writer: FileWriter,
  fn: FieldFunction,
  rules: ReadSchema | undefined,
  placed: Placed,
  told: Told,
  isPassword = false,
): string[] {
  if (rules === undefined || placed.readOnly || !placed.inForm) return []
  const own: string[] = []
  const { min, max, step, integer, item } = rules
  // Spec: a `text` is sent without the spaces at its ends; a password, or any other field, keeps what does it.
  const isTrimmed = rules.trims === true && (fn !== FieldFunction.text || isPassword)
  let more = rules.refined === true || rules.kept === true || isTrimmed
  if (fn === FieldFunction.text) {
    // Spec: a required text is never saved empty, which is what a minimum of one says.
    if (min !== undefined && !(min === "1" && rules.optional !== true)) own.push(`minLength: ${min}`)
    if (max !== undefined) own.push(`maxLength: ${max}`)
  } else if (fn === FieldFunction.number || fn === FieldFunction.money) {
    if (integer === true && fn === FieldFunction.number) own.push("integer: true")
    if (min !== undefined) own.push(`min: ${min}`)
    if (max !== undefined) own.push(`max: ${max}`)
    if (step !== undefined) own.push(`step: ${step}`)
  } else {
    const isList = rules.type === ReadType.array
    if (isList && min !== undefined && min !== "0") own.push(`min: ${min}`)
    if (isList && max !== undefined) own.push(`max: ${max}`)
    const limited = !isList && ((min !== undefined && min !== "1") || max !== undefined)
    const inItem = item?.min ?? item?.max ?? item?.format ?? item?.refined ?? item?.kept ?? item?.trims
    more ||= limited || (inItem !== undefined && fn !== FieldFunction.lines)
  }
  if (more && !placed.schemaStays) {
    if (writer.portable(rules.at) && (rules.at.module.file === writer.module.file || placed.inside === true))
      own.push(`schema: ${writer.text(rules.at)}`)
    else own.push(`\u0001${told.key}`)
  }
  return own
}

export const isOff = (writer: FileWriter, found: Expression) => writer.text(found) === "false"

export function filterOption(writer: FileWriter, told: Told, fn: FieldFunction, account: Account): string | undefined {
  const { filter } = told
  if (filter === undefined) return undefined
  const as = nameOf(writer, filter, "as")
  const by = as === OldKind.multiSelect ? "multiple" : undefined
  if (by !== undefined) account.settled("filter", "as")
  const named = by === undefined ? undefined : `${writer.fromSdk("Filter")}.${by}`
  const parts: string[] = []
  const all = filter.get("allLabel")
  const tokens = filter.get("tokens")
  const initial = filter.get("default")
  if (all !== undefined) parts.push(`allLabel: ${writer.label(all)}`)
  if (tokens !== undefined) parts.push(`tokens: ${writer.text(tokens)}`)
  if (initial !== undefined) parts.push(`initial: ${writer.text(initial)}`)
  account.settled("filter", "allLabel", "tokens", "default")
  if (parts.length === 0) return `filter: ${named ?? "true"}`
  return `filter: { ${[...(named === undefined ? [] : [`by: ${named}`]), ...parts].join(", ")} }`
}

export function columnOption(
  writer: FileWriter,
  { column }: Told,
  placed: Placed,
  account: Account,
): string | undefined {
  if (!placed.inList) return "column: false"
  const names = ["width", "align", "mobile", "link", "editable"]
  const parts = names.flatMap((name) => {
    const found = column?.get(name)
    return found === undefined ? [] : [`${name}: ${writer.text(found)}`]
  })
  const empty = column?.get("empty")
  if (empty !== undefined) parts.push(`empty: ${writer.label(empty)}`)
  account.settled("column", ...names, "empty")
  const hidden = column?.get("hidden")
  if (hidden !== undefined && writer.text(hidden) === "true" && placed.optionalColumn)
    account.settled("column", "hidden")
  if (parts.length > 0)
    return `column: { ${[...(placed.optionalColumn ? ["optional: true"] : []), ...parts].join(", ")} }`
  return placed.optionalColumn ? `column: ${writer.fromSdk("Column")}.optional` : undefined
}

// Spec: a field's `can` answered false to leave it out; it answers `Hidden` now, and a plain boolean doesn't compile.
// A column and its form field with a rule each take both, so neither shows more than it did.
export function canOption(writer: FileWriter, told: Told, account: Account): string | undefined {
  const asked = [told.column?.get("can"), told.field?.get("can")].filter((found) => found !== undefined)
  const [can, other] = asked
  if (can === undefined) return undefined
  for (const found of asked) account.said("can", found)
  const hidden = `|| ${writer.fromSdk("Hidden")}`
  if (other !== undefined && writer.text(other) !== writer.text(can))
    return `can: (context) => ((${writer.text(can)})(context) && (${writer.text(other)})(context)) ${hidden}`
  const arrow = arrowOf(can.module, can.span)
  if (arrow === undefined || arrow.block) return `can: (context) => (${writer.text(can)})(context) ${hidden}`
  const body = textOf(can.module, arrow.body)
  const head = can.module.text.slice(can.span.start, arrow.body.start)
  return `can: ${head}${/\?|=>/u.test(body) ? `(${body})` : body} ${hidden}`
}

export function rule(writer: FileWriter, told: Told): { own?: string; check?: string } {
  const found = told.field?.get("validate")
  if (found === undefined) return {}
  const arrow = arrowOf(found.module, found.span)
  if (arrow !== undefined && arrow.params.length <= 1) return { own: `validate: ${writer.text(found)}` }
  const value = told.key.includes("-") ? `values[${quoted(told.key)}]` : `values.${told.key}`
  const names = arrow?.params.map((span) => textOf(found.module, span)) ?? []
  if (arrow === undefined || arrow.block || !names.every((name) => /^[\w$]+$/u.test(name)))
    return { check: `(${writer.text(found)})(${value}, values)`.replace(/^\(([\w$]+\([^()]*\))\)/u, "$1") }
  const [first = "", second = ""] = names
  const body = textOf(found.module, arrow.body)
    .replaceAll(new RegExp(`(?<![\\w$.])${second}(?![\\w$])`, "gu"), "\u0002")
    .replaceAll(new RegExp(`(?<![\\w$.])${first}(?![\\w$])`, "gu"), value)
    .replaceAll("\u0002", "values")
  return { check: body }
}

// Spec: a function that takes less than a rule offers is called with what it takes, or it doesn't compile.
function called(writer: FileWriter, declared: Expression, given: readonly string[]): string {
  const { module, span } = writer.project.value(declared)
  const taken = arrowOf(module, span)?.params.length ?? given.length
  return `(${writer.text(declared)})(${given.slice(0, taken).join(", ")})`
}

export function lockedRule(writer: FileWriter, declared: Expression): string {
  const { module, span } = declared
  const arrow = arrowOf(module, span)
  const [row = "", rest = ""] = arrow?.params.map((each) => textOf(module, each)) ?? []
  const body = arrow === undefined ? "" : module.text.slice(arrow.body.start, span.end)
  const others = rest === "" ? "" : /^\{([^{}]*)\}$/u.exec(rest)?.[1]?.trim()
  if (arrow === undefined || others === undefined || !/^[\w$]*$/u.test(row))
    return `(_values, { row, session }) => ${called(writer, declared, ["row", "{ session }"])}`
  const taken = [...(row === "" || row.startsWith("_") ? [] : [asRow(row)]), ...(others === "" ? [] : [others])]
  return `(${taken.length === 0 ? "" : `_values, { ${taken.join(", ")} }`}) => ${body}`
}

function contextNames(pattern: string): Map<string, string> | undefined {
  if (pattern === "") return new Map()
  const inside = /^\{([^{}=]*)\}$/u.exec(pattern)?.[1]
  const parts = inside
    ?.split(",")
    .flatMap((part) => (part.trim() === "" ? [] : [part.split(":").map((each) => each.trim())]))
  if (parts === undefined || !parts.every((part) => part.every((name) => /^[\w$]+$/u.test(name)))) return undefined
  return new Map(parts.map(([name = "", own]) => [name, own ?? name]))
}

const wakes = `${reviewMark} 0.12 never gave a line's rule the record, so what this one asks of it had no effect: it gets the record now, and can start to apply.`

// Spec: a line's rule is asked its own values first, and has the record and the session beside them.
export function childRule(writer: FileWriter, declared: Expression, first: RuleName, todos: string[]): string {
  const { module, span } = declared
  const arrow = arrowOf(module, span)
  const [own = "", context = "", more] = arrow?.params.map((each) => textOf(module, each)) ?? []
  const names = contextNames(context)
  const isPlain = /^[\w$]*$/u.test(own) && more === undefined
  const isKnown = names !== undefined && [...names.keys()].every((name) => name in RuleName)
  if (arrow === undefined || !isPlain || !isKnown || (own !== "" && !own.startsWith("_") && names.has(first))) {
    const given = first === RuleName.row ? recordName : RuleName.values
    const { module: from, span: held } = writer.project.value(declared)
    const taken = arrowOf(from, held)?.params.map((each) => textOf(from, each))
    // Spec: what it takes says whether it reads the record; one that can't be read may.
    const [rowAt, contextAt] = first === RuleName.row ? [taken?.[0], taken?.[1]] : [undefined, taken?.[1]]
    const inContext = contextAt === undefined ? undefined : contextNames(contextAt)
    const readsRow = rowAt !== undefined && !rowAt.startsWith("_")
    const readsContext = contextAt !== undefined && (inContext === undefined || inContext.has(RuleName.row))
    if (taken === undefined || readsRow || readsContext) todos.push(wakes)
    return `(values, { record, session }) => ${called(writer, declared, [given, "{ row: record, values, session }"])}`
  }
  if (own !== "" && !own.startsWith("_")) names.set(first, own)
  const [values, record, session] = [names.get(RuleName.values), names.get(RuleName.row), names.get(RuleName.session)]
  const beside = [
    ...(record === undefined ? [] : [record === recordName ? record : `record: ${record}`]),
    ...(session === undefined ? [] : [session === RuleName.session ? session : `session: ${session}`]),
  ]
  const body = module.text.slice(arrow.body.start, span.end)
  if (record !== undefined && new RegExp(`(?<![\\w$.])${record}(?![\\w$]|\\??\\.)`, "u").test(body))
    todos.push(
      `its rule asked whether there was a \`${record}\`, and \`record\` is always there: the form's values over the saved record.`,
    )
  else if (record !== undefined) todos.push(wakes)
  const taken = beside.length === 0 ? (values ?? "") : `${values ?? "_values"}, { ${beside.join(", ")} }`
  return `(${taken}) => ${body}`
}

/**
 * What a text typed twice repeats: `matches: "password"`. Nothing for a value that's sent, one inside another, or one
 * whose form lacks the field it names, which a `check` compares.
 */
export function matchOption(
  writer: FileWriter,
  { field, key }: Told,
  fn: FieldFunction,
  beside: readonly string[] = [],
): string | undefined {
  const found = field?.get("validate")
  if (found === undefined || fn !== FieldFunction.text || !isTrue(writer, field, "transient")) return undefined
  const { module } = found
  const { root, steps } = chainOf(module, found.span) ?? {}
  if (root?.call === undefined || steps?.length !== 0 || !localNames(module, "matches").includes(root.name))
    return undefined
  const [path, message] = root.call.args
  const name = path === undefined ? undefined : writer.project.string({ module, span: path })
  if (name === undefined || name === key || !beside.includes(name)) return undefined
  return message === undefined
    ? `matches: ${quoted(name)}`
    : `matches: { field: ${quoted(name)}, message: ${writer.label({ module, span: message })} }`
}

export function valueOptions(writer: FileWriter, told: Told, fn: FieldFunction, account: Account): string[] {
  const own: string[] = []
  const { field, relation } = told
  for (const name of ["upload", "altField", "total", "layout", "series", "transient"]) {
    const found = field?.get(name)
    if (found === undefined || (name === "transient" && isOff(writer, found))) continue
    own.push(`${name}: ${writer.text(found)}`)
    account.said(name, found)
  }
  const several = field?.get("multiple")
  if (several !== undefined && isTrue(writer, field, "multiple")) {
    const files = fn === FieldFunction.file || fn === FieldFunction.image
    if (files || (fn === FieldFunction.relation && relation?.multiple !== true)) own.push("multiple: true")
    if (files || [FieldFunction.relation, FieldFunction.choice, FieldFunction.tags].some((each) => each === fn))
      account.said("multiple", several)
  }
  const create = field?.get("create")
  if (create !== undefined && relation !== undefined && !isOff(writer, create)) {
    own.push(`create: ${writer.text(create)}`)
    account.said("create", create)
  }
  return own
}
