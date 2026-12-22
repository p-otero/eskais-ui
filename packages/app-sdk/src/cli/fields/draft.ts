import { callText } from "./call-text.ts"
import { computedChild } from "./computed-child.ts"
import { shownMarks } from "./related-can.ts"
import { FormStage } from "../../core/constants.ts"
import { readable } from "../../core/readable.ts"
import { Account, innerFields, unsaid } from "./account.ts"
import { isScalar, merged } from "./children.ts"
import { loadedName, target, titleField, type listed } from "./old-resource.ts"
import {
  canOption,
  childRule,
  columnOption,
  filterOption,
  isOff,
  limits,
  lockedRule,
  rule,
  matchOption,
  valueOptions,
} from "./options.ts"
import { nameOf, pick, settleKinds, type Picked } from "./pick.ts"
import { dataSchema, propertySchema } from "./property-schema.ts"
import { ReadType, type ReadSchema } from "./schema.ts"
import { keyText, quoted } from "./syntax.ts"
import {
  Opened,
  RuleName,
  innerRules,
  type Children,
  type Draft,
  type FieldDraft,
  type Placed,
  type Told,
  noRules,
} from "./terms.ts"
import { fieldWords } from "./words.ts"
import { FieldFunction, FileWriter, reviewMark, todoMark } from "./writer.ts"

const describe = (told: Told, name: string) =>
  [told.column, told.field].map((options) => options?.get(name)).find((found) => found !== undefined)

function pickRelation({
  target: related,
  show,
  load,
  multiple,
  extra,
  columns = [],
}: NonNullable<Told["relation"]>): Picked {
  return {
    fn: FieldFunction.relation,
    own: [
      `\u0000() => ${related}`,
      `show: ${quoted(show)}`,
      ...(load ? ["load: true"] : []),
      ...(multiple === true ? ["multiple: true"] : []),
      ...(extra ?? []),
      ...(columns.length === 0 ? [] : [`columns: [${columns.map(quoted).join(", ")}]`]),
    ],
  }
}

const pickedChildren = ({ list, fields, rules }: Children): Picked => ({
  fn: list ? FieldFunction.lines : FieldFunction.group,
  own: [`\u0000${fields}`, ...rules],
})

function pickChildren(writer: FileWriter, told: Told, { place, loaded }: Placed, account: Account): Picked | undefined {
  const read = told.read ?? told.input
  const list = read?.type === ReadType.array
  const fields = innerFields(writer, told.field)
  const object = list ? read.item : read
  if (object?.type !== ReadType.object || object.properties?.size === 0 || fields === undefined) return undefined
  const written = childFields(writer, object, place, { fields, loaded })
  if (written === undefined) return undefined
  account.settled("field", "fields")
  return pickedChildren({ list, ...written })
}

/** One field function's call from what the lists and the schema said of its key. */
export function draftField(writer: FileWriter, told: Told, placed: Placed): FieldDraft {
  const todos: string[] = []
  const { key, column, field, read } = told
  const { place, takes } = placed
  const account = new Account(writer, told)
  if (told.children !== undefined) account.settled("field", "fields")
  const picked: Picked | undefined =
    told.relation !== undefined
      ? pickRelation(told.relation)
      : told.children !== undefined
        ? pickedChildren(told.children)
        : (pick(writer, told, placed, todos, account) ?? pickChildren(writer, told, placed, account))
  if (told.relation !== undefined) todos.push(...shownMarks(writer, told.relation))
  // Spec: only the record's own relations are read apart, so a line has to bring the record it picks.
  const picks = takes.inner === true && told.relation === undefined ? field?.get("resource") : undefined
  if (picks !== undefined) {
    const { project } = writer
    const at = target(project, picks)
    const name = writer.text(at ?? picks)
    const show = titleField(project, picks) ?? "name"
    todos.push(...shownMarks(writer, { target: name, at, show }))
    todos.push(
      `its form picked one of \`${name}\`: when each line brings that record with its \`id\` and \`${show}\`, write \`${loadedName(key, () => false)}: ${writer.field(FieldFunction.relation)}(() => ${name}, { show: ${quoted(show)}, input: ${quoted(key)} })\`.`,
    )
    account.settled("field", "resource")
  }
  const mark = () => {
    const ui = new Set(["cell", "render"])
    const base = writer.field(picked?.fn ?? FieldFunction.data)
    for (const { name, found } of account.left())
      if (ui.has(name))
        todos.push(
          `its ${name} was \`${writer.text(found).replaceAll(/\s+/gu, " ")}\`: make it a component and call \`withUi(${base}, { ${name === "cell" ? "cell" : "control"}: … })\` in place of \`${base}\`, which keeps the rest, or say \`display: (value, row) => …\` for plain text.`,
        )
    todos.push(
      ...unsaid(
        writer,
        account.left().filter(({ name }) => !ui.has(name)),
        picked === undefined ? "`data`" : undefined,
      ),
    )
  }
  if (picked === undefined) {
    todos.push(
      "no field function holds a value of this type: it's read and never shown, so give it a function of its own with `withUi` to show it.",
    )
    mark()
    const call = { fn: FieldFunction.data, first: [dataSchema(writer, told)], options: [] }
    return { key, call, code: callText(writer, call), todos }
  }
  const { fn } = picked
  settleKinds(writer, told, picked, account)
  const rules = told.input ?? read
  const options: string[] = []
  const said = describe(told, "label") ?? told.filter?.get("label")
  const inCatalog = place === undefined ? undefined : fieldWords(writer.words, writer.module, place, key)
  if (said !== undefined) options.push(`label: ${writer.label(said)}`)
  else if (inCatalog !== undefined) options.push(`label: ${quoted(inCatalog)}`)
  else if (read?.title !== undefined) options.push(`label: ${writer.label(read.title)}`)
  else if (read === undefined && told.relation === undefined) options.push(`label: ${quoted(readable(key))}`)
  account.said("label", said)
  const other = field?.get("label")
  if (other !== undefined && said !== undefined && writer.label(other) !== writer.label(said)) {
    todos.push(`its form called it ${writer.label(other)}: a field has one label.`)
    account.said("label", other)
  }
  const description = field?.get("description") ?? read?.description
  if (description !== undefined) options.push(`description: ${writer.label(description)}`)
  account.said("description", description)
  const placeholder = field?.get("placeholder")
  if (placeholder !== undefined) options.push(`placeholder: ${writer.label(placeholder)}`)
  account.said("placeholder", placeholder)

  const readOnly = field?.get("readOnly")
  const fixed = (readOnly !== undefined && writer.text(readOnly) === "true") || rules?.readOnly === true
  // Spec: a line sends the value nobody edits, so it's locked and not `readOnly`, which leaves it out.
  const inner = takes.inner === true
  const written = placed.inForm && !placed.readOnly && (!fixed || inner)
  // Spec: a plain `z.string()` takes an empty text, which `required` refuses, and a flag is never empty.
  const blank =
    rules?.type === ReadType.string &&
    (rules.blank === true || (rules.format === undefined && rules.refined !== true && (rules.min ?? "0") === "0")) &&
    fn === FieldFunction.text
  const isPassword = picked.own.some((option) => option.endsWith(".password"))
  // Spec: an action's form had no value for a text nobody typed, and the schema asked for one; once typed and deleted,
  // or opened with one, it took an empty one.
  const isAsked = blank && rules.blank !== true && placed.opened === Opened.no
  // Spec: a create may send `null` for it, which `required` refuses.
  const optional = rules?.optional === true || rules?.filled === true || rules?.nullable === true
  if (written && rules !== undefined && !optional && (!blank || isAsked) && fn !== FieldFunction.flag)
    options.push("required: true")
  if (written && !optional && blank && rules.blank !== true && placed.opened !== undefined) {
    // Spec: an empty password was never one to keep.
    if (isAsked && !isPassword)
      todos.push(
        `${reviewMark} \`${key}\` had to be typed and could be sent empty once its text was deleted; \`required\` refuses an empty one. Take \`required\` out if it may be empty.`,
      )
    if (placed.opened === Opened.unknown)
      todos.push(
        `${reviewMark} \`${key}\` may be sent empty, as its \`z.string()\` allowed where the form opened with a text. Add \`required: true\` if it can't be.`,
      )
  }
  if (!placed.readOnly && ((fixed && !inner) || !placed.inForm)) options.push("readOnly: true")
  if (fixed || placed.readOnly) account.said("readOnly", readOnly)
  const only = nameOf(writer, field, "only")
  if (only !== undefined) {
    options.push(`only: ${writer.fromSdk("Stage")}.${only === FormStage.edit ? "update" : only}`)
    account.settled("field", "only")
  }
  options.push(
    ...picked.own.filter((part) => !part.startsWith("\u0000")),
    ...limits(writer, fn, rules, placed, told, isPassword),
  )
  const sortable = column?.get("sortable")
  if (sortable !== undefined && !isOff(writer, sortable)) options.push(`sortable: ${writer.text(sortable)}`)
  account.said("sortable", sortable)
  const filter = filterOption(writer, told, fn, account)
  if (filter !== undefined) options.push(filter)
  const shown = columnOption(writer, told, placed, account)
  if (shown !== undefined) options.push(shown)
  const hidden = field?.get("hidden")
  const alwaysHidden = hidden !== undefined && writer.text(hidden) === "true"
  const span = field?.get("colSpan")
  if (alwaysHidden) options.push("form: false")
  else if (span !== undefined && placed.inForm) options.push(`form: { colSpan: ${writer.text(span)} }`)
  // Spec: a field that is in no form has no width there.
  account.said("colSpan", span)
  if (read?.nullable === true) options.push("nullable: true")
  if (told.children !== undefined && read?.optional === true) options.push(`loaded: ${writer.fromSdk("Loaded")}.detail`)
  const repeats = takes.check ? matchOption(writer, told, fn, placed.beside) : undefined
  if (repeats !== undefined) {
    options.push(repeats)
    account.settled("field", "transient")
  }
  const others = new Map([...(field ?? [])].filter(([name]) => name !== "transient"))
  options.push(...valueOptions(writer, repeats === undefined ? told : { ...told, field: others }, fn, account))
  const can = canOption(writer, told, account)
  if (can !== undefined) options.push(can)
  const asked = repeats === undefined ? rule(writer, told) : {}
  const worded = written && !optional && fn === FieldFunction.text ? rules?.emptyMessage : undefined
  if (asked.own !== undefined) options.push(asked.own)
  else if (worded !== undefined) options.push(`validate: (value) => value === "" && ${writer.label(worded)}`)
  if (worded !== undefined && asked.own !== undefined)
    todos.push(`an empty one said ${writer.label(worded)}: answer it from its \`validate\`.`)
  if (asked.own !== undefined || takes.check) account.settled("field", "validate")
  if (alwaysHidden || takes.hidden) account.settled("field", "hidden")
  if (takes.locked) account.settled("field", "readOnly")
  mark()
  const settled = options.flatMap((option) => {
    if (!option.startsWith("\u0001")) return [option]
    if (placed.inside !== true) return [`schema: ${propertySchema(writer, told)}`]
    todos.push(
      `its schema \`${writer.text((rules ?? read)!.at)}\` checks more than its options: give it as \`schema\`.`,
    )
    return []
  })
  const first = picked.own.filter((part) => part.startsWith("\u0000")).map((part) => part.slice(1))
  const call = { fn, first, options: settled }
  const locked = readOnly !== undefined && takes.locked && !isOff(writer, readOnly) ? readOnly : undefined
  return {
    key,
    call,
    code: callText(writer, call),
    todos,
    check: takes.check ? asked.check : undefined,
    hidden:
      hidden !== undefined && takes.hidden && !alwaysHidden && !isOff(writer, hidden)
        ? inner
          ? childRule(writer, hidden, RuleName.values, todos)
          : writer.text(hidden)
        : undefined,
    locked: fixed
      ? inner && !alwaysHidden
        ? "() => true"
        : undefined
      : locked === undefined
        ? undefined
        : inner
          ? childRule(writer, locked, RuleName.row, todos)
          : lockedRule(writer, locked),
  }
}

export const commented = (todos: readonly string[]) =>
  todos
    .map((todo) => `// ${todo.startsWith(reviewMark) ? "" : `${todoMark} `}${todo.replaceAll(/\s+/gu, " ")}\n`)
    .join("")

export const memberText = ({ key, code, todos }: Draft) => `${commented(todos)}${keyText(key)}: ${code}`

/** The rules of some fields as the definition, the lines or the group that holds them takes them. */
export const rulesText = (drafts: readonly Draft[]) =>
  (["hidden", "locked"] as const).flatMap((name) => {
    const entries = drafts.flatMap((draft) =>
      draft[name] === undefined ? [] : [`${keyText(draft.key)}: ${draft[name]}`],
    )
    return entries.length === 0 ? [] : [`${name}: { ${entries.join(", ")} }`]
  })

/** The fields of a child schema, as the object `lines` and `group` take, and the rules over them. */
export function childFields(
  writer: FileWriter,
  schema: ReadSchema | undefined,
  place: string | undefined,
  lists: {
    columns?: ReturnType<typeof listed>
    fields?: ReturnType<typeof listed>
    loaded?: ReadonlyMap<string, string> | undefined
    /** The only ones edited, and in this order; every one of the schema by default. */
    only?: readonly string[]
    /** They're only shown, so nothing asks for them. */
    isShown?: boolean
  } = {},
): Omit<Children, "list"> | undefined {
  if (schema?.properties === undefined) return undefined
  const columns = new Map(lists.columns?.map(({ key, options }) => [key, options]))
  const fields = new Map(lists.fields?.map(({ key, options }) => [key, options]))
  const keys = lists.only ?? merged([...columns.keys()], merged([...fields.keys()], [...schema.properties.keys()]))
  const { properties } = schema
  const computed: string[] = []
  const drafts = keys.map((key): Draft => {
    const read = properties.get(key)
    const column = read === undefined && !fields.has(key) ? columns.get(key) : undefined
    const worked =
      column &&
      computedChild(writer, { key, column, properties }, (told) =>
        draftField(writer, told, {
          inList: true,
          optionalColumn: false,
          inForm: true,
          readOnly: true,
          schemaStays: true,
          place,
          takes: noRules,
        }),
      )
    if (worked !== undefined) {
      computed.push(`${keyText(worked.draft.key)}: ${worked.value}`)
      return worked.draft
    }
    const told: Told = { key, read, column: columns.get(key), field: fields.get(key) }
    if (read !== undefined && !columns.has(key) && !fields.has(key) && (key === "id" || !isScalar(read)))
      return { key, code: `${writer.field(FieldFunction.data)}(${dataSchema(writer, told)})`, todos: [] }
    return draftField(writer, told, {
      inList: columns.size === 0 || columns.has(key),
      optionalColumn: false,
      inForm: lists.isShown !== true,
      readOnly: lists.isShown === true,
      schemaStays: false,
      place,
      takes: innerRules,
      inside: true,
      ...(lists.loaded === undefined ? {} : { loaded: lists.loaded }),
    })
  })
  return {
    fields: `{\n${drafts.map(memberText).join(",\n")},\n}`,
    rules: [...(computed.length === 0 ? [] : [`computed: { ${computed.join(", ")} }`]), ...rulesText(drafts)],
  }
}
