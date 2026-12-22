import { ReadType } from "./schema.ts"
import { FieldFunction } from "./writer.ts"
import type { Edit } from "../migrate-source.ts"
import { callText } from "./call-text.ts"
import { commented, draftField, memberText } from "./draft.ts"
import { moneyOptions } from "./pick.ts"
import { nameSchema } from "./property-schema.ts"
import { lost } from "./account.ts"
import { OldKind, Opened, asRow, type Draft, type FieldDraft, type Options, type Rules, type Told } from "./terms.ts"
import type { Expression } from "./project.ts"
import { definitionOptions, localNames, resourceAt } from "./old-resource.ts"
import {
  arrowOf,
  bare,
  callsFrom,
  commentAbove,
  elementsOf,
  isNamed,
  membersOf,
  quoted,
  ternaryOf,
  textOf,
  type Member,
  type Span,
} from "./syntax.ts"
import type { FileWriter } from "./writer.ts"

const makers = ["defineAction", "defineBulkAction"] as const

type Inherited = { label: string | undefined; minor: boolean; money: boolean; currency: Expression | undefined }

function inheritedFrom(writer: FileWriter, resource: Expression | undefined, key: string): Inherited | undefined {
  const old = resource === undefined ? undefined : resourceAt(writer.project, resource)
  const options = old?.options
  if (options === undefined) return undefined
  const lists = ["columns", "fields"].flatMap((name) => {
    const list = options.get(name)
    const at = list === undefined ? undefined : writer.project.value(list)
    return at === undefined
      ? []
      : (elementsOf(at.module, at.span) ?? []).map((span) => writer.project.entries({ module: at.module, span }))
  })
  const found = lists.filter((entries): entries is Map<string, Expression> => {
    const name = entries?.get("key")
    return name !== undefined && writer.project.string(name) === key
  })
  const says = (name: string) => found.map((entries) => entries.get(name)).find((each) => each !== undefined)
  const label = says("label")
  const keyAt = options.get("key")
  const resourceKey = keyAt === undefined ? undefined : writer.project.string(keyAt)
  const worded =
    resourceKey === undefined ? undefined : writer.words.find(writer.module, `resources.${resourceKey}.fields.${key}`)
  const minor = says("minorUnits")
  const currency = says("currency")
  return {
    label:
      label !== undefined && label.module === writer.module
        ? writer.label(label)
        : worded === undefined
          ? undefined
          : quoted(worded),
    minor: minor !== undefined && writer.text(minor) === "true",
    currency: currency?.module === writer.module ? currency : undefined,
    money:
      minor !== undefined ||
      currency !== undefined ||
      (says("as") !== undefined && writer.project.string(says("as")!) === OldKind.currency),
  }
}

function answered(writer: FileWriter, span: Span): { members: Member[]; row: string | undefined } | undefined {
  const { module } = writer
  const arrow = arrowOf(module, span)
  const body = bare(module, arrow === undefined ? span : arrow.body)
  if (arrow?.block === true) return undefined
  const choice = ternaryOf(module, body)
  const objects = [body, ...(choice === undefined ? [] : [choice.yes, choice.no])].flatMap(
    (each) => membersOf(module, each) ?? [],
  )
  const parameter = arrow?.params[0]
  return {
    members: objects,
    row: parameter === undefined ? undefined : /^[\w$]+/u.exec(textOf(module, parameter))?.[0],
  }
}

function openedWith(defaults: Member | undefined, opens: ReturnType<typeof answered>, key: string): Opened {
  if (defaults === undefined) return Opened.no
  if (opens?.members.some((each) => each.key === key) === true) return Opened.yes
  const isWhole =
    opens !== undefined && opens.members.length > 0 && opens.members.every((each) => each.key !== undefined)
  return isWhole ? Opened.no : Opened.unknown
}

type Input = { edits: Edit[]; left: string[]; converted?: boolean }

const FieldsAt = { input: "input", schema: "schema", fields: "fields" } as const

type Asked = {
  /** The member that held the schema. */
  readonly from: typeof FieldsAt.input | typeof FieldsAt.schema
  /** The one that holds the field functions. */
  readonly to: typeof FieldsAt.input | typeof FieldsAt.fields
  /** Where the catalog words them. */
  readonly place?: string | undefined
}

const actionRules: Rules = { check: true, hidden: true, locked: false }
const settingsRules: Rules = { ...actionRules, hidden: false }

const actionInput: Asked = { from: FieldsAt.input, to: FieldsAt.input }

const word = (name: string) => new RegExp(`(?<![\\w$.])${name.replaceAll("$", "\\$")}(?![\\w$])`, "u")

/** The `input` schema and the `fields` of an action, a transition or a set of settings, as one object of fields. */
export function inputEdits(
  writer: FileWriter,
  members: readonly Member[],
  resource: Expression | undefined,
  { from, to, place }: Asked = actionInput,
): Input {
  const { module, project, reader } = writer
  const member = (key: string) => members.find((each) => each.key === key)
  const input = member(from)
  const fields = member("fields")
  if (input === undefined) return { edits: [], left: [] }
  const leave = (why: string): Input => ({
    edits: [{ start: input.start, end: input.start, text: commented([why]) }],
    left: [why],
  })
  const inputAt = { module, span: input.value }
  const held = project.value(inputAt)
  // Spec: an object of fields is this form already.
  if (membersOf(held.module, held.span) !== undefined) return { edits: [], left: [] }
  const read = reader.read(inputAt)
  if (read.properties === undefined)
    return leave(
      `its schema can't be read here: \`${to}\` is an object of field functions now, \`{ amount: money({ required: true }) }\`.`,
    )
  const declared =
    fields === undefined ? new Map<string, Expression>() : project.entries({ module, span: fields.value })
  if (declared === undefined) return leave(`its fields are computed: \`${to}\` is an object of field functions now.`)
  const todos: string[] =
    read.refined === true ? ["its schema checks several fields at once: those rules go in `check`."] : []
  const defaults = member("defaults")
  const opens = defaults === undefined ? undefined : answered(writer, defaults.value)
  const seeded = new Map<string, { text: string; member: Member }>()
  const drafts: Draft[] = []
  const text = writer.text(inputAt)
  nameSchema(writer, /^[\w$]+$/u.test(text) ? text : undefined, read.properties.keys())
  const order = [...read.properties.keys()]
  let previous: string | undefined
  for (const key of declared.keys()) {
    if (!order.includes(key)) order.splice(previous === undefined ? order.length : order.indexOf(previous) + 1, 0, key)
    previous = key
  }
  for (const key of order) {
    const field = declared.get(key)
    const options: Options | undefined = field === undefined ? undefined : project.entries(field)
    if (field !== undefined && options === undefined)
      return leave(`the field \`${key}\` is computed: \`${to}\` is an object of field functions now.`)
    const is = (name: string) => {
      const found = options?.get(name)
      return found !== undefined && writer.text(found) === "true"
    }
    const seed = opens?.members.find((each) => each.key === key)
    if (is("transient") && is("hidden") && seed !== undefined) {
      seeded.set(key, { text: textOf(module, seed.value), member: seed })
      // Spec: nothing shows it, so how its money is written says nothing.
      todos.push(...lost(writer, options, ["transient", "hidden", "minorUnits", "currency"]))
      continue
    }
    const own = read.properties.get(key)
    const told: Told = { key, field: options, read: own }
    const inherited = options?.has("label") === true ? undefined : inheritedFrom(writer, resource, key)
    const relation = options?.get("resource")
    const target = relation === undefined ? undefined : arrowOf(relation.module, relation.span)
    if (relation !== undefined && target !== undefined) {
      const shown = definitionOptions(project, { module: relation.module, span: target.body })?.get("title")
      const title = shown === undefined ? undefined : arrowOf(shown.module, shown.span)
      const show =
        title === undefined || shown === undefined
          ? undefined
          : /\.([\w$]+)$/u.exec(textOf(shown.module, title.body))?.[1]
      if (show === undefined)
        todos.push(`\`show\` of \`${key}\` is a guess: name the field of the related record people read.`)
      Object.assign(told, {
        relation: {
          target: textOf(relation.module, target.body),
          at: { module: relation.module, span: target.body },
          show: show ?? "name",
          load: true,
          multiple: own?.type === ReadType.array,
        },
      })
    }
    const draft = draftField(writer, told, {
      inList: true,
      optionalColumn: false,
      inForm: true,
      readOnly: false,
      schemaStays: false,
      place,
      takes: from === FieldsAt.schema ? settingsRules : actionRules,
      ...(from === FieldsAt.input ? { opened: openedWith(defaults, opens, key) } : {}),
      beside: order,
    })
    const units = options?.get("minorUnits")
    const minor = units === undefined ? inherited?.minor === true : writer.text(units) === "true"
    drafts.push(withInherited(writer, draft, inherited === undefined ? undefined : { ...inherited, minor }))
  }

  const edits: Edit[] = []
  const hidden = drafts.flatMap((draft) => (draft.hidden === undefined ? [] : [`${draft.key}: ${draft.hidden}`]))
  const parts = [
    `${to}: {${drafts.length === 0 ? "" : `\n${drafts.map((draft) => `${memberText(draft)},\n`).join("")}`}}`,
  ]
  if (hidden.length > 0) parts.push(`hidden: { ${hidden.join(", ")} }`)
  const checks = drafts.flatMap((draft) =>
    draft.check === undefined ? [] : [`${draft.key}: ${seededCheck(draft.check, seeded)}`],
  )
  if (checks.length > 0) {
    const body = checks.join(", ")
    const row = opens?.row !== undefined && word(opens.row).test(body) ? opens.row : undefined
    parts.push(`check: (values${row === undefined ? "" : `, { ${asRow(row)} }`}) => ({ ${body} })`)
  }
  edits.push({ start: input.start, end: input.end, text: `${commented(todos)}${parts.join(",\n")}` })
  if (fields !== undefined) edits.push(removed(module.code, fields, module.text))
  for (const { member: seed } of seeded.values()) edits.push(removed(module.code, seed, module.text))
  return { converted: true, edits, left: [...todos, ...drafts.flatMap((draft) => draft.todos)] }
}

function seededCheck(check: string, seeded: ReadonlyMap<string, { text: string }>): string {
  return [...seeded].reduce(
    (text, [key, { text: value }]) =>
      text.replaceAll(new RegExp(`(?<![\\w$.])values\\.${key}(?![\\w$])`, "gu"), () => value),
    check,
  )
}

function withInherited(writer: FileWriter, draft: FieldDraft, inherited: Inherited | undefined): Draft {
  if (inherited === undefined || draft.call.fn === FieldFunction.data) return draft
  const todos = [...draft.todos]
  const { call } = draft
  const money = inherited.money && call.fn === FieldFunction.number
  const own = money ? moneyOptions(writer, inherited.minor, inherited.currency, todos) : []
  const label = inherited.label === undefined ? [] : [`label: ${inherited.label}`]
  const kept = call.options.filter(
    (option) => !(money && option === "integer: true") && !(label.length > 0 && option.startsWith("label: ")),
  )
  const code = callText(writer, {
    ...call,
    fn: money ? FieldFunction.money : call.fn,
    options: [...label, ...own, ...kept],
  })
  return { ...draft, code, todos }
}

/** A member taken out with the comma after it, or before it for the last one, and the comment above it. */
export function removed(code: string, { start, end }: Span, text = code): Edit {
  const after = /^\s*,[^\S\n]*\n?/u.exec(code.slice(end))
  const above = commentAbove({ text, code }, start)
  const from = above === "" ? start : text.lastIndexOf(above.trim(), start)
  if (after !== null) return { start: from, end: end + after[0].length, text: "" }
  const before = /,\s*$/u.exec(code.slice(0, from))
  return { start: before === null ? from : before.index, end, text: "" }
}

const optionsOf = (writer: FileWriter, span: Span | undefined) =>
  span === undefined ? undefined : membersOf(writer.module, span)

function labelEdit(writer: FileWriter, members: readonly Member[], resource: Expression | undefined): Edit[] {
  const id = members.find((each) => each.key === "id")
  const said = members.find((each) => each.key === "label")
  if (said !== undefined) {
    const text = textOf(writer.module, said.value)
    const label = writer.label({ module: writer.module, span: said.value })
    return label === text ? [] : [{ start: said.value.start, end: said.value.end, text: label }]
  }
  const name = id === undefined ? undefined : writer.project.string({ module: writer.module, span: id.value })
  if (id === undefined || name === undefined) return []
  const keyAt = resource === undefined ? undefined : resourceAt(writer.project, resource)?.options?.get("key")
  const key = (keyAt === undefined ? undefined : writer.project.string(keyAt)) ?? name.split(".")[0] ?? ""
  const tail = name.startsWith(`${key}.`) ? name.slice(key.length + 1) : name
  const found = writer.words.find(writer.module, `resources.${key}.actions.${tail}`)
  return found === undefined ? [] : [{ start: id.end, end: id.end, text: `,\nlabel: ${quoted(found)}` }]
}

export function actionEdits(writer: FileWriter): Input {
  const { module } = writer
  const edits: Edit[] = []
  const left: string[] = []
  const take = (found: Input) => {
    edits.push(...found.edits)
    left.push(...found.left)
  }
  for (const maker of makers)
    for (const name of localNames(module, maker))
      for (const match of module.code.matchAll(new RegExp(`(?<![\\w$.])${name}(?=\\s*[<(])`, "gu"))) {
        const { calls } = callsFrom(module, match.index)
        const last = calls.at(-1)
        const members = optionsOf(writer, last?.args.at(-1))
        if (last === undefined || members === undefined) continue
        const resource = last.args.length > 1 && last.args[0] !== undefined ? { module, span: last.args[0] } : undefined
        const found = inputEdits(writer, members, resource)
        take(found)
        edits.push(...labelEdit(writer, members, resource))
        // Spec: the row, the input and the result are read from the resource, the fields and the work.
        const types = calls[0]?.types
        if (
          types !== undefined &&
          calls.length === 1 &&
          found.edits.length > 0 &&
          (found.converted === true || resource !== undefined)
        )
          edits.push({ start: types.start - 1, end: types.end + 1, text: "" })
      }
  for (const name of localNames(module, "defineWorkflow"))
    for (const match of module.code.matchAll(new RegExp(`(?<![\\w$.])${name}(?=\\s*[<(])`, "gu"))) {
      const members = optionsOf(writer, callsFrom(module, match.index).calls.at(-1)?.args[0])
      const resource = members?.find(isNamed("resource"))
      for (const transition of optionsOf(writer, members?.find((each) => each.key === "transitions")?.value) ?? [])
        take(
          inputEdits(
            writer,
            optionsOf(writer, transition.value) ?? [],
            resource === undefined ? undefined : { module, span: resource.value },
          ),
        )
    }
  for (const name of localNames(module, "defineSettings"))
    for (const match of module.code.matchAll(new RegExp(`(?<![\\w$.])${name}(?=\\s*[<(])`, "gu"))) {
      const { calls } = callsFrom(module, match.index)
      const members = optionsOf(writer, calls.at(-1)?.args[0])
      const id = members?.find(isNamed("id"))
      if (members === undefined || id === undefined) continue
      const key = writer.project.string({ module, span: id.value })
      const place = key === undefined ? undefined : `settings.${key}`
      const found = inputEdits(writer, members, undefined, { from: FieldsAt.schema, to: FieldsAt.fields, place })
      take(found)
      const types = calls[0]?.types
      if (types !== undefined && found.converted === true)
        edits.push({ start: types.start - 1, end: types.end + 1, text: "" })
      const title = place === undefined ? undefined : writer.words.find(module, `${place}.title`)
      if (title !== undefined && !members.some(isNamed("label")))
        edits.push({ start: id.end, end: id.end, text: `,\nlabel: ${quoted(title)}` })
    }
  return { edits, left }
}
