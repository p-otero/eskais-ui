import { isRecord } from "../core/guards.ts"
import { canContextOf, type CanContext } from "../permissions/permissions.ts"
import { valuesOver } from "../resource/values-over.ts"
import type { Session } from "../session/session.ts"
import { isIn } from "./field-json.ts"
import { inputKeyOf, saidOf } from "./field-said.ts"
import { Stage } from "./field-constants.ts"
import { savedLine, trimmedValues, trimOf } from "./field-trim.ts"
import type { Fields } from "./field.ts"

type Values = Readonly<Record<string, unknown>>

/** What a rule about one field is asked besides its values. */
export type AskedRule = {
  readonly row: unknown
  readonly values: Values
  readonly session: Session | undefined
  /** The values of the form as they are now, over the saved record. */
  readonly record?: Values
}

/** What `askedValues` reads of a field: a resolved one's, or one of `askedFields`. */
export type AskedField = {
  readonly key: string
  readonly required: boolean
  /** A list that must be there, also empty. */
  readonly asked?: boolean | undefined
  /** Whether a rule says when it shows. */
  readonly ruled?: boolean | undefined
  /** Whether it's a text sent without the spaces at its ends. */
  readonly trim?: boolean | undefined
  readonly fields?: readonly AskedField[] | undefined
  /** A method, so a resolved field's over its row type fits. */
  hidden(values: Values, context?: AskedRule): boolean
}

export type AskedContext = {
  /** The record an edit changes, or the one an action runs on. */
  readonly row?: unknown
  readonly session?: Session | undefined
  /** What the values go over, for a rule that reads the record they're in. */
  readonly record?: unknown
  /** The values as they were saved: what a hidden field keeps, and a text nobody changed. Without it, a text's is `row`'s. */
  readonly saved?: unknown
}

export type Asked = {
  /** The values with each text trimmed, without what's hidden or with it as it was saved. */
  readonly values: Values
  /** The paths left out: `reason`, `lines.0.reason`. */
  readonly hidden: readonly string[]
  /** Those of `hidden` that were given another value than the saved one. */
  readonly refused: readonly string[]
  /** The paths of what shows, is `required` and has no value. */
  readonly missing: readonly string[]
}

const isEmpty = (value: unknown) =>
  value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0)

export const isRuled = (field: AskedField): boolean => field.ruled === true || (field.fields?.some(isRuled) ?? false)

const recordOf = (value: unknown): Values => (isRecord(value) ? value : {})

type Asking = { readonly row: unknown; readonly session: Session | undefined; readonly record: Values }

function walk(fields: readonly AskedField[], values: Values, saved: unknown, asking: Asking, at: string): Asked {
  const own: Record<string, unknown> = { ...values }
  const hidden: string[] = []
  const refused: string[] = []
  const missing: string[] = []
  const under = (key: string, children: readonly AskedField[], value: Values, was: unknown) => {
    const inner = walk(children, value, was, { ...asking, row: undefined }, `${key}.`)
    hidden.push(...inner.hidden)
    refused.push(...inner.refused)
    missing.push(...inner.missing)
    return inner.values
  }
  for (const field of fields) {
    const { key } = field
    const path = `${at}${key}`
    const was = recordOf(saved)[key]
    if (field.ruled === true && field.hidden(values, { ...asking, values })) {
      hidden.push(path)
      if (!isEmpty(own[key]) && JSON.stringify(own[key]) !== JSON.stringify(was)) refused.push(path)
      if (was === undefined) delete own[key]
      else own[key] = was
      continue
    }
    const value = own[key]
    // Spec: an empty list is a value, which only its `min` refuses, in the schema.
    const isAsked = field.ruled === true && (field.required || field.asked === true)
    if (isAsked && !Array.isArray(value) && isEmpty(value)) missing.push(path)
    const children = field.fields?.some(isRuled) === true ? field.fields : undefined
    if (children === undefined) continue
    if (Array.isArray(value))
      own[key] = value.map((line: unknown, index) =>
        isRecord(line) ? under(`${path}.${String(index)}`, children, line, savedLine(line, was)) : line,
      )
    else if (isRecord(value)) own[key] = under(path, children, value, was)
  }
  return { values: own, hidden, refused, missing }
}

/**
 * What a form, an agent or an import sends of its values: a text goes without the spaces at its ends, a field its rule
 * hides is left out, or as it was `saved`, and one that's `required` is asked for while it shows. The children of lines
 * and groups follow their own rules.
 */
export function askedValues(fields: readonly AskedField[], given: unknown, context: AskedContext = {}): Asked {
  const values = trimmedValues(fields, recordOf(given), context.saved ?? context.row)
  if (!fields.some(isRuled)) return { values, hidden: [], refused: [], missing: [] }
  const record = recordOf(valuesOver(values, context.record))
  return walk(fields, values, context.saved, { row: context.row, session: context.session, record }, "")
}

type HideRule = (values: Values, context: AskedRule & CanContext & { readonly record: Values }) => boolean
type Hides = Readonly<Record<string, HideRule | undefined>>

/** The rule that says when a field shows, by its own key or the one its body sends. */
export const ruleOf = <Rule>(
  rules: Readonly<Record<string, Rule | undefined>> | undefined,
  key: string,
  field: Fields[string],
): Rule | undefined => rules?.[key] ?? rules?.[inputKeyOf(key, field)]

/** Fields and their `hidden` rules as `askedValues` reads them, with no words: an action's input. */
export function askedFields(fields: Fields, hides: Hides | undefined): AskedField[] {
  return Object.entries(fields).flatMap(([key, field]) => {
    if (!isIn(field, Stage.create)) return []
    const said = saidOf(field)
    const rule = ruleOf<HideRule>(hides, key, field)
    return [
      {
        key: inputKeyOf(key, field),
        required: said.required === true,
        ruled: rule !== undefined,
        trim: trimOf(field, fields),
        hidden: (values: Values, context: AskedRule = { row: undefined, values, session: undefined }) =>
          rule?.(values, { ...context, ...canContextOf(context.session), record: context.record ?? {} }) === true,
        ...(said.fields === undefined ? {} : { fields: askedFields(said.fields, said.hidden) }),
      },
    ]
  })
}
