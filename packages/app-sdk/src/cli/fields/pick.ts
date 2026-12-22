import { isOneOf } from "../../core/guards.ts"
import { MoneyUnits } from "../../field/field-constants.ts"
import { ReadType, type ReadSchema } from "./schema.ts"
import type { Account } from "./account.ts"
import { valuesObject } from "./words.ts"
import { type Expression } from "./project.ts"
import { OldKind, type Options, type Placed, type Told } from "./terms.ts"
import { definedValues, heldValues } from "./defined-values.ts"
import { arrowOf, quoted, textOf } from "./syntax.ts"
import { FieldFunction, FileWriter } from "./writer.ts"
export type Picked = { fn: FieldFunction; own: string[] }

const textFormats: ReadonlySet<string | undefined> = new Set(["email", "url", "password"])

const formFormats: Readonly<Record<string, string>> = {
  textarea: "multiline",
  email: "email",
  password: "password",
  markdown: "markdown",
}

const sameName = [
  FieldFunction.date,
  FieldFunction.datetime,
  FieldFunction.time,
  FieldFunction.duration,
  FieldFunction.color,
  FieldFunction.tags,
  FieldFunction.recurrence,
  FieldFunction.number,
  FieldFunction.file,
  FieldFunction.image,
]

export const nameOf = (writer: FileWriter, options: Options | undefined, key: string) => {
  const found = options?.get(key)
  return found === undefined ? undefined : writer.project.string(found)
}

export const isTrue = (writer: FileWriter, options: Options | undefined, key: string) => {
  const found = options?.get(key)
  return found !== undefined && writer.text(found) === "true"
}

function moneyIn(writer: FileWriter, told: Told) {
  const each = [told.column, told.field, told.filter].filter((options) => options !== undefined)
  const minor = each.some((options) => isTrue(writer, options, "minorUnits"))
  const currency = each.map((options) => options.get("currency")).find((found) => found !== undefined)
  const said = each.some((options) => nameOf(writer, options, "as") === OldKind.currency)
  return { minor, currency, is: minor || currency !== undefined || said }
}

function currencyKey(
  { module, span }: Expression,
  loaded: ReadonlyMap<string, string> | undefined,
): string | undefined {
  const arrow = arrowOf(module, span)
  if (arrow === undefined) return undefined
  const names = arrow.params.map((parameter) => /^[\w$]+/u.exec(textOf(module, parameter))?.[0] ?? "")
  const read = textOf(module, arrow.body).replace(/^String\(([^()]*)\)$/u, "$1")
  // Spec: a line's amount reads the line's own currency, and then its record's.
  const [, name = "", path] = /^([\w$]+)\??\.([\w$]+(?:\??\.[\w$]+)*)(?:\s*\?\?\s*undefined)?$/u.exec(read) ?? []
  if (path === undefined || !names.includes(name)) return undefined
  const [head = "", ...rest] = path.split(/\??\./u)
  return rest.length === 0 ? head : [loaded?.get(head) ?? head, ...rest].join(".")
}

/** The options that say how a money field is kept, past what the app says. */
export function moneyOptions(
  writer: FileWriter,
  minor: boolean,
  currency: Expression | undefined,
  todos: string[],
  loaded?: ReadonlyMap<string, string>,
): string[] {
  const own: string[] = []
  const units = minor ? MoneyUnits.minor : MoneyUnits.major
  const appMoney = writer.money
  if (appMoney?.units !== units) own.push(`units: ${writer.fromSdk("MoneyUnits")}.${units}`)
  if (currency === undefined) {
    if (appMoney === undefined)
      todos.push('this money has no `defineApp` that says its currency: give it one here, `currency: "EUR"`.')
    else if (appMoney.currency !== undefined && own.length > 0) own.push(`currency: ${quoted(appMoney.currency)}`)
    return own
  }
  const literal = writer.project.string(currency)
  const field = currencyKey(currency, loaded)
  if (literal !== undefined) {
    if (own.length > 0 || literal !== appMoney?.currency) own.push(`currency: ${quoted(literal)}`)
  } else if (field !== undefined) own.push(`currencyField: ${quoted(field)}`)
  else
    todos.push(
      `its currency was \`${writer.text(currency)}\`: name the field that holds it with \`currencyField\`, or its path (\`"invoice.currency"\`).`,
    )
  return own
}

function choiceArgument(
  writer: FileWriter,
  told: Told,
  place: string | undefined,
  values: readonly string[] | undefined,
): string | undefined {
  const each = [told.column, told.field, told.filter]
  const given = each.map((options) => options?.get("values")).find((found) => found !== undefined)
  const labels = [told.field, told.column]
    .map((options) => options?.get("valueLabels"))
    .find((found) => found !== undefined)
  const tones = told.column?.get("tones")
  if (given !== undefined && labels === undefined && tones === undefined) return writer.text(given)
  const list = given === undefined ? values : writer.reader.valuesIn(given)?.values
  const worded = labels === undefined ? undefined : writer.project.entries(labels)
  const toned = tones === undefined ? undefined : writer.project.entries(tones)
  const all = list ?? [...new Set([...(worded?.keys() ?? []), ...(toned?.keys() ?? [])])]
  if (all.length === 0) return undefined
  const base = given === undefined ? undefined : definedValues(writer, given, all)
  const tone = (value: string) => {
    const own = toned?.get(value)
    return own === undefined ? base?.tone(value) : writer.text(own)
  }
  const held = labels === undefined ? heldValues(writer, all, tone) : undefined
  if (held !== undefined) return held
  const object = valuesObject(
    all,
    (value) => {
      const own = worded?.get(value)
      const found =
        place === undefined
          ? undefined
          : (writer.words.find(writer.module, `${place}.values.${told.key}.${value}`) ??
            writer.words.find(writer.module, `${place}.values.${value}`))
      return own === undefined
        ? (base?.label(value) ?? (found === undefined ? undefined : quoted(found)))
        : writer.label(own)
    },
    tone,
  )
  return `${writer.fromSdk("defineValues")}(${object})`
}

const instant = /(?:At|_at|Time|_time)$|^timestamp$/u

// Spec: a kind a list asked for is written when the function, or an option it took, says the same.
function honours(as: string, { fn, own }: Picked): boolean {
  const has = (part: string) => own.some((each) => each.endsWith(part))
  const isDate = fn === FieldFunction.date || fn === FieldFunction.datetime
  const isNumber = fn === FieldFunction.number || fn === FieldFunction.money
  const isChoice = fn === FieldFunction.choice || fn === FieldFunction.relation
  const format = formFormats[as]
  if (format !== undefined) return has(`.${format}`)
  if (as === OldKind.text) return fn === FieldFunction.text || has("ChoiceLook.text")
  if (as === OldKind.link) return has(".url")
  if (as === OldKind.currency) return fn === FieldFunction.money
  if (as === OldKind.relativeTime) return has("relative: true")
  if (as === OldKind.avatar) return has("ImageLook.avatar")
  if (as === OldKind.boolean || as === OldKind.switch || as === OldKind.checkbox) return fn === FieldFunction.flag
  if (as === OldKind.status || as === OldKind.badge || as === OldKind.radio) return fn === FieldFunction.choice
  if (as === OldKind.select) return isChoice
  if (as === OldKind.resource) return fn === FieldFunction.relation
  if (as === OldKind.rows) return fn === FieldFunction.lines
  if (as === OldKind.object) return fn === FieldFunction.group
  if (as === OldKind.dateRange) return isDate
  if (as === OldKind.numberRange) return isNumber
  if (as === OldKind.search) return fn === FieldFunction.text
  return as === fn
}

/** What of `as`, of money and of a related record the picked function says. */
export function settleKinds(writer: FileWriter, told: Told, picked: Picked, account: Account) {
  for (const list of ["column", "field", "filter"] as const) {
    const as = nameOf(writer, told[list], "as")
    if (as !== undefined && honours(as, picked)) account.settled(list, "as")
    if (picked.fn === FieldFunction.relation) account.settled(list, "resource")
    if (picked.fn === FieldFunction.money) account.settled(list, "minorUnits")
  }
  if (picked.fn === FieldFunction.money) account.said("currency", moneyIn(writer, told).currency)
}

// Spec: what a create takes counts when the record doesn't say it: a password is only in the create's schema.
function readOf({ read, input }: Told): ReadSchema | undefined {
  if (read === undefined || read.type === ReadType.other) return input ?? read
  return read.format === undefined && input?.format !== undefined && input.type === read.type
    ? { ...read, format: input.format }
    : read
}

export function pick(
  writer: FileWriter,
  told: Told,
  placed: Placed,
  todos: string[],
  account: Account,
): Picked | undefined {
  const read = readOf(told)
  const formAs = nameOf(writer, told.field, "as")
  const columnAs = nameOf(writer, told.column, "as")
  const filterAs = nameOf(writer, told.filter, "as")
  const money = moneyIn(writer, told)
  const item = read?.type === ReadType.array ? read.item : undefined
  const known = read?.type === ReadType.enum ? read.values : item?.type === ReadType.enum ? item.values : undefined
  const listed = [told.field, told.filter]
    .map((options) => options?.get("options"))
    .find((found) => found !== undefined)
  const several = isTrue(writer, told.field, "multiple") || read?.type === ReadType.array
  const text = (format?: string): Picked => ({
    fn: FieldFunction.text,
    own: format === undefined ? [] : [`format: ${writer.fromSdk("TextFormat")}.${format}`],
  })

  if (money.is)
    return {
      fn: FieldFunction.money,
      own: moneyOptions(writer, money.minor, money.currency, todos, placed.loaded),
    }
  if (formAs !== undefined && formFormats[formAs] !== undefined) return text(formFormats[formAs])
  const named =
    told.column?.has("tones") === true ||
    told.column?.has("values") === true ||
    told.field?.has("values") === true ||
    told.filter?.has("values") === true
  const chosen =
    named || known !== undefined || listed !== undefined || columnAs === OldKind.status || columnAs === OldKind.badge
  if (chosen && !(read?.type === ReadType.boolean)) {
    const argument =
      choiceArgument(writer, told, placed.place, known) ?? (listed === undefined ? undefined : writer.text(listed))
    if (argument !== undefined) {
      const first = (name: string, ...lists: readonly (Options | undefined)[]) =>
        account.said(
          name,
          lists.map((options) => options?.get(name)).find((found) => found !== undefined),
        )
      first("values", told.column, told.field, told.filter)
      // Spec: words and tones this can't read, one by one, aren't in the values it writes.
      const legible = (options: Options | undefined, name: string) => {
        const found = options?.get(name)
        return found !== undefined && writer.project.entries(found) !== undefined ? options : undefined
      }
      first("valueLabels", legible(told.field, "valueLabels"), legible(told.column, "valueLabels"))
      first("tones", legible(told.column, "tones"))
      if (listed !== undefined && argument === writer.text(listed)) account.said("options", listed)
      const own: string[] = []
      if (several) own.push("multiple: true")
      const toned = told.column?.has("tones") === true || told.column?.get("values") !== undefined
      if (columnAs === OldKind.text) own.push(`look: ${writer.fromSdk("ChoiceLook")}.text`)
      else if (columnAs === OldKind.badge && toned) own.push(`look: ${writer.fromSdk("ChoiceLook")}.badge`)
      const few = known !== undefined && known.length <= 3
      if ((formAs === OldKind.radio && !few) || (formAs === OldKind.select && (few || known === undefined)))
        own.push(`control: ${writer.fromSdk("ChoiceControl")}.${formAs}`)
      return { fn: FieldFunction.choice, own: [`\u0000${argument}`, ...own] }
    }
    todos.push(
      `it showed as a ${columnAs ?? "choice"} and its values aren't in the source: give \`choice\` their \`defineValues\`.`,
    )
  }
  if (formAs !== undefined && isOneOf(sameName, formAs)) return { fn: formAs, own: [] }
  if (formAs === OldKind.checkbox)
    return { fn: FieldFunction.flag, own: [`control: ${writer.fromSdk("FlagControl")}.checkbox`] }
  if (formAs === OldKind.switch) return { fn: FieldFunction.flag, own: [] }
  if (filterAs === OldKind.checkbox) {
    // Spec: a flag has one control, for its form and its filter.
    if (told.field === undefined)
      return { fn: FieldFunction.flag, own: [`control: ${writer.fromSdk("FlagControl")}.checkbox`] }
    todos.push(
      `its filter was a checkbox and its form a switch: \`control: ${writer.fromSdk("FlagControl")}.checkbox\` makes both a checkbox.`,
    )
  }
  if (columnAs === OldKind.relativeTime) return { fn: FieldFunction.datetime, own: ["relative: true"] }
  if (columnAs === OldKind.boolean) return { fn: FieldFunction.flag, own: [] }
  if (columnAs === OldKind.link) return text("url")
  if (columnAs === OldKind.avatar) {
    if (placed.inForm && !placed.readOnly)
      todos.push(
        "its column showed an avatar and its form a text: `withUi(text, { cell: … })` in place of `text` gives the column one and keeps the rest.",
      )
    else return { fn: FieldFunction.image, own: [`look: ${writer.fromSdk("ImageLook")}.avatar`] }
  }
  // Spec: a date kept as a text says so nowhere but in how it was filtered.
  if (filterAs === OldKind.dateRange && read?.type === ReadType.string && read.format === undefined)
    return { fn: instant.test(told.key) ? FieldFunction.datetime : FieldFunction.date, own: [] }
  if (columnAs !== undefined && isOneOf(sameName, columnAs)) return { fn: columnAs, own: [] }
  if (told.field?.has("upload") === true) return { fn: FieldFunction.file, own: [] }
  if (read === undefined || read.type === ReadType.other) {
    if (filterAs === OldKind.dateRange) return { fn: FieldFunction.date, own: [] }
    if (filterAs === OldKind.numberRange) return { fn: FieldFunction.number, own: [] }
    if (filterAs === OldKind.checkbox || filterAs === OldKind.boolean) return { fn: FieldFunction.flag, own: [] }
    return read === undefined ? text() : undefined
  }
  if (read.type === ReadType.boolean) return { fn: FieldFunction.flag, own: [] }
  if (read.type === ReadType.number) return { fn: FieldFunction.number, own: [] }
  if (read.type === ReadType.array)
    return item?.type === ReadType.string ? { fn: FieldFunction.tags, own: [] } : undefined
  if (read.type === ReadType.object) return undefined
  const { format } = read
  if (textFormats.has(format)) return text(format)
  if (format !== undefined && isOneOf(sameName, format)) return { fn: format, own: [] }
  return text(Number(read.max ?? 0) > 255 ? "multiline" : undefined)
}
