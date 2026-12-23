import { ServiceErrorKind } from "../core/constants.ts"
import { ServiceFailure, serviceError } from "../core/errors.ts"
import { isRecord } from "../core/guards.ts"
import { Stage } from "../field/field-constants.ts"
import type { Fields } from "../field/field.ts"
import { bodyOf, bodyTools } from "../field/body-of.ts"
import { checkFields, withoutTransient, type CheckedField } from "../forms/field-checks.ts"
import type { CatalogPlace } from "../i18n/translate.ts"
import { resolveText, type Locale } from "../i18n/locale.ts"
import { isValidationFailure, type StandardSchema } from "../resource/standard-schema.ts"
import { shortId } from "../core/short-id.ts"
import type { Session } from "../session/session.ts"
import type { ActionSpec, AnyActionHidden } from "./action-options.ts"

type Checked = Pick<ActionSpec<never, never, never>, "check">
type Asks = Pick<ActionSpec<never, never, never>, "inputFields" | "hidden">

// Spec: an `input` that isn't a schema is a record of fields, which the types say and JavaScript can't.
const isFields = (input: unknown): input is Fields =>
  isRecord(input) && Object.values(input).every((field) => isRecord(field) && "type" in field && "options" in field)

/** An action's `input` as the package keeps it: its fields, and the schema they make, where a field `hidden` may leave out is optional. */
export function inputSpec(
  id: string,
  input: unknown,
  hidden?: AnyActionHidden,
): { input?: StandardSchema<unknown, unknown>; inputFields?: Fields } {
  if (input === undefined) return {}
  if (!isFields(input)) throw new TypeError(`"${id}": \`input\` takes field functions: { amount: money() }.`)
  return Object.keys(input).length === 0 ? {} : { input: bodyOf(input, Stage.create, hidden), inputFields: input }
}

/** Where an action's words go in a catalog: its label at its own key, its fields' under it. */
export function actionPlace(id: string, resource: string | undefined): CatalogPlace {
  const base = resource === undefined ? `actions.${id}` : `resources.${resource}.actions.${shortId(id, resource)}`
  return { scope: resource, key: (path) => (path === "label" ? base : `${base}.${path}`) }
}

/** What `check` answers for `values` on `row`, worded, by field. */
export function checkedInput(
  { check }: Checked,
  values: unknown,
  row: unknown,
  locale: Locale | undefined,
): Record<string, string> {
  if (check === undefined) return {}
  const answers = check(isRecord(values) ? values : {}, { row }) ?? {}
  return Object.fromEntries(
    Object.entries(answers).flatMap(([key, text]) => {
      const worded = resolveText(text, locale)
      return worded === undefined || worded === "" ? [] : [[key, worded]]
    }),
  )
}

/** Who an action's input is asked for: the row it runs on and the session. */
export type AskedFor = { readonly row: unknown; readonly session: Session | undefined }

/**
 * An input as it's sent, its texts trimmed and without the fields its rules hide, and what shows, is `required` and lacks a value, by field.
 */
export function askedInput(
  { inputFields, hidden }: Asks,
  input: unknown,
  { row, session }: AskedFor,
  locale: Locale | undefined,
): { readonly input: unknown; readonly refused: readonly string[]; readonly missing: Record<string, string> } {
  if (inputFields === undefined || !isRecord(input)) return { input, refused: [], missing: {} }
  const tools = bodyTools()
  const { values, refused, missing } = tools.asked(tools.fields(inputFields, hidden), input, {
    row,
    session,
    record: row,
  })
  const message = missing.length === 0 ? "" : tools.required(locale)
  return { input: values, refused, missing: Object.fromEntries(missing.map((path) => [path, message])) }
}

/**
 * `askedInput` for a run, which may come without the form. Spec: a rule can read a field that's only in the form, so an
 * input that lacks one was judged where it had it, or by an agent that never sees it, and is only trimmed.
 */
export function ranInput(
  options: Asks,
  input: unknown,
  asked: AskedFor,
  locale: Locale | undefined,
): ReturnType<typeof askedInput> {
  const given = isRecord(input) ? input : {}
  const isPartial = [...formOnly(options.inputFields)].some((key) => !(key in given))
  return askedInput(isPartial ? { inputFields: options.inputFields } : options, input, asked, locale)
}

/** What a form sends of `input`, without what's hidden or only in the form, and what fails in it, by field. */
export function submittedForm(
  options: Asks & Checked & { readonly input?: StandardSchema<unknown, unknown> | undefined },
  { fields, input, row, session }: AskedFor & { readonly fields: readonly CheckedField[]; readonly input: unknown },
  locale: Locale | undefined,
): { readonly sent: unknown; readonly checked: Record<string, string> } {
  const asked = askedInput(options, input, { row, session }, locale)
  const sent = isRecord(asked.input) ? withoutTransient(fields, asked.input) : asked.input
  return {
    sent,
    checked: { ...asked.missing, ...checkedForm(options, { fields, input: asked.input, sent, row }, locale) },
  }
}

/** What a form's values fail, by field: each field's own rule, then `check` once the schema accepts what is `sent`. */
export function checkedForm(
  options: Checked & { readonly input?: StandardSchema<unknown, unknown> | undefined },
  form: { fields: readonly CheckedField[]; input: unknown; sent: unknown; row: unknown },
  locale: Locale | undefined,
): Record<string, string> {
  const { fields, input, sent, row } = form
  const own = checkFields(fields, input, locale)
  if (options.check === undefined || Object.keys(own).length > 0) return own
  const result = options.input?.["~standard"].validate(sent)
  // Spec: a schema that answers later is checked by the run, which waits for it.
  if (result !== undefined && (result instanceof Promise || isValidationFailure(result))) return {}
  return checkedInput(options, input, row, locale)
}

/** Fails with each of `problems` at its field, as a schema's issues do. */
export function refuseProblems(problems: Readonly<Record<string, string>>) {
  const fields = Object.entries(problems).map(([path, message]) => ({ path, message }))
  if (fields.length === 0) return
  const message = fields.map((field) => field.message).join(" ")
  throw new ServiceFailure(serviceError(ServiceErrorKind.validation, message, { fields }))
}

/** The keys of `fields` that are only in the form, which a run without one never has. */
export const formOnly = (fields: Fields | undefined): ReadonlySet<string> =>
  new Set(
    Object.entries(fields ?? {})
      .filter(([, { options }]) => isRecord(options) && options.transient === true)
      .map(([key]) => key),
  )
