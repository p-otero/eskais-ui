import type { StandardSchemaV1 } from "@standard-schema/spec"

import { isRecord, stringOf } from "@/lib/narrow"

export const FormIssueCode = {
  required: "required",
  minLength: "minLength",
  maxLength: "maxLength",
  minItems: "minItems",
  maxItems: "maxItems",
  min: "min",
  max: "max",
  multipleOf: "multipleOf",
  decimals: "decimals",
  email: "email",
  url: "url",
  pattern: "pattern",
  invalid: "invalid",
  currency: "currency",
  server: "server",
} as const
export type FormIssueCode = (typeof FormIssueCode)[keyof typeof FormIssueCode] | (string & {})

type FormIssue = {
  code: FormIssueCode
  /** The field's name, as a dot path like `address.city`; `root` for the form as a whole. */
  field: string
  /** The field's label, when it is a string. */
  label?: string
  /** Values the message may use, like `{ min: 3 }`. */
  params: Record<string, unknown>
  /** The sentence the schema or the server wrote for it; never a validator's built-in text. */
  message?: string
}

/** A message: a string with `{param}` placeholders (`{label}` too), or a function of the issue. */
type FormMessage = string | ((issue: FormIssue) => string)

type FormMessageDictionary = Partial<Record<FormIssueCode, FormMessage>>

/** A dictionary, or a function that returns the text for an issue, `undefined` to fall back to the defaults. */
type FormMessages = FormMessageDictionary | ((issue: FormIssue) => string | undefined)

/** An error from your code or your server: plain text, or a code your `messages` translate. */
type FormErrorInput = string | { code: string; params?: Record<string, unknown>; message?: string }

type FormErrors = {
  fieldErrors?: Record<string, FormErrorInput>
  message?: FormErrorInput
}

const plural = (count: unknown, one: string, other: string) => (count === 1 ? one : other)

const formMessagesEn: FormMessageDictionary = {
  required: "This field is required.",
  minLength: ({ params }) => `Use at least ${String(params.min)} ${plural(params.min, "character", "characters")}.`,
  maxLength: ({ params }) => `Use at most ${String(params.max)} ${plural(params.max, "character", "characters")}.`,
  minItems: "Choose at least {min}.",
  maxItems: "Choose at most {max}.",
  min: ({ params }) =>
    params.inclusive === false ? `Enter more than ${String(params.min)}.` : `Enter ${String(params.min)} or more.`,
  max: ({ params }) =>
    params.inclusive === false ? `Enter less than ${String(params.max)}.` : `Enter ${String(params.max)} or less.`,
  multipleOf: "Enter a multiple of {multipleOf}.",
  decimals: ({ params }) =>
    params.max === 0
      ? "Enter a whole number."
      : `Use at most ${String(params.max)} ${plural(params.max, "decimal", "decimals")}.`,
  email: "Enter a valid email address.",
  url: "Enter a valid URL.",
  pattern: "Use the expected format.",
  invalid: "Enter a valid value.",
  currency: "Its currency isn't known: {field} is missing.",
}

const formMessagesEs: FormMessageDictionary = {
  required: "Este campo es obligatorio.",
  minLength: ({ params }) => `Escribe al menos ${String(params.min)} ${plural(params.min, "carácter", "caracteres")}.`,
  maxLength: ({ params }) =>
    `Escribe como máximo ${String(params.max)} ${plural(params.max, "carácter", "caracteres")}.`,
  minItems: "Elige al menos {min}.",
  maxItems: "Elige como máximo {max}.",
  min: ({ params }) =>
    params.inclusive === false ? `Introduce más de ${String(params.min)}.` : `Introduce ${String(params.min)} o más.`,
  max: ({ params }) =>
    params.inclusive === false
      ? `Introduce menos de ${String(params.max)}.`
      : `Introduce ${String(params.max)} o menos.`,
  multipleOf: "Introduce un múltiplo de {multipleOf}.",
  decimals: ({ params }) =>
    params.max === 0
      ? "Introduce un número entero."
      : `Usa como máximo ${String(params.max)} ${plural(params.max, "decimal", "decimales")}.`,
  email: "Introduce un correo electrónico válido.",
  url: "Introduce una URL válida.",
  pattern: "Usa el formato indicado.",
  invalid: "Introduce un valor válido.",
  currency: "No se conoce su moneda: falta {field}.",
}

function interpolate(template: string, issue: FormIssue) {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => {
    if (key === "label") return issue.label ?? ""
    const value = issue.params[key]
    return value === undefined ? match : stringOf(value)
  })
}

function messageFrom(layer: FormMessages | undefined, issue: FormIssue) {
  if (!layer) return undefined
  if (typeof layer === "function") return layer(issue)
  const message = layer[issue.code]
  if (message === undefined) return undefined
  return typeof message === "function" ? message(issue) : interpolate(message, issue)
}

/**
 * The text for an issue: the sentence the server or the schema wrote for it, then the first layer that has one, then
 * English, then its code.
 */
function resolveFormMessage(issue: FormIssue, ...layers: (FormMessages | undefined)[]) {
  if (issue.message) return issue.message
  for (const layer of [...layers, formMessagesEn]) {
    const message = messageFrom(layer, issue)
    if (message !== undefined) return message
  }
  return issue.code
}

/** Messages from a `t(key, params)` function (i18next, FormatJS, Lingui…): keys are `<prefix>.<code>`, unless the code already starts with the prefix. */
function createFormMessages(
  t: (key: string, params: Record<string, unknown>) => string | undefined,
  prefix = "form",
): (issue: FormIssue) => string | undefined {
  return (issue) => {
    const key = issue.code.startsWith(`${prefix}.`) ? issue.code : `${prefix}.${issue.code}`
    const text = t(key, { ...issue.params, field: issue.label })
    return text === undefined || text === key ? undefined : text
  }
}

const translationKey = /^[A-Za-z_$][\w$-]*(\.[\w$-]+)+$/

const codedPrefix = "@@form:"

/**
 * A schema message that carries its code and params, for schemas whose issues have no codes, like Effect Schema:
 * `@@form:<code>` or `@@form:<code>|<JSON params>`. Any code round-trips, built-in or a dotted key. A plain dotted
 * key (`"form.name.taken"`), alone or with its `|<JSON params>` as App SDK's schemas write it, reads as coded too.
 */
function formIssueMessage(code: string, params?: Record<string, unknown>) {
  const head = `${codedPrefix}${code}`
  return params === undefined || Object.keys(params).length === 0 ? head : `${head}|${JSON.stringify(params)}`
}

function paramsFrom(json: string): Record<string, unknown> | undefined {
  try {
    const params: unknown = JSON.parse(json)
    if (isRecord(params) && !Array.isArray(params)) return params
  } catch {
    return undefined
  }
  return undefined
}

function codedMessage(message: string): Pick<FormIssue, "code" | "params"> | undefined {
  const prefixed = message.startsWith(codedPrefix)
  const body = prefixed ? message.slice(codedPrefix.length) : message
  const split = body.indexOf("|")
  const code = split < 0 ? body : body.slice(0, split)
  if (prefixed ? !code : !translationKey.test(code)) return undefined
  const params = split < 0 ? {} : paramsFrom(body.slice(split + 1))
  if (params) return { code, params }
  return prefixed ? { code, params: {} } : undefined
}

function isEmptyValue(value: unknown) {
  return value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0)
}

function bound(value: unknown) {
  return typeof value === "bigint" ? Number(value) : value
}

const listKinds = new Set<unknown>(["array", "set"])
const TEXT_KIND = "string"

function vendorCode(issue: Record<string, unknown>, value: unknown): Pick<FormIssue, "code" | "params"> | undefined {
  const code = issue.code
  const kind = issue.origin ?? issue.type
  const many = Array.isArray(value) || listKinds.has(kind)
  const text = typeof value === "string" || kind === TEXT_KIND
  if (code === "too_small") {
    const min = bound(issue.minimum)
    if (text && min === 1) return { code: "required", params: {} }
    if (many || text) return { code: many ? "minItems" : "minLength", params: { min } }
    return { code: "min", params: { min, inclusive: issue.inclusive !== false } }
  }
  if (code === "too_big") {
    const max = bound(issue.maximum)
    if (many || text) return { code: many ? "maxItems" : "maxLength", params: { max } }
    return { code: "max", params: { max, inclusive: issue.inclusive !== false } }
  }
  if (code === "not_multiple_of") {
    const multipleOf = bound(issue.divisor ?? issue.multipleOf)
    return { code: "multipleOf", params: { multipleOf } }
  }
  if (code === FormIssueCode.currency) return { code, params: { field: issue.field } }
  if (code === FormIssueCode.decimals) return { code, params: { max: issue.maximum } }
  const format = code === "invalid_format" ? issue.format : code === "invalid_string" ? issue.validation : undefined
  if (format === FormIssueCode.email || format === FormIssueCode.url) return { code: format, params: {} }
  if (format !== undefined) return { code: "pattern", params: { pattern: stringOf(issue.pattern ?? format) } }

  switch (issue.type) {
    case "non_empty":
      return { code: "required", params: {} }
    case "min_length":
      return { code: many ? "minItems" : "minLength", params: { min: issue.requirement } }
    case "max_length":
      return { code: many ? "maxItems" : "maxLength", params: { max: issue.requirement } }
    case "min_value":
      return { code: "min", params: { min: issue.requirement } }
    case "max_value":
      return { code: "max", params: { max: issue.requirement } }
    case "multiple_of":
      return { code: "multipleOf", params: { multipleOf: issue.requirement } }
    case "email":
    case "url":
      return { code: issue.type, params: {} }
    case "regex":
      return { code: "pattern", params: { pattern: String(issue.requirement) } }
    default:
      return undefined
  }
}

// Spec: Zod keeps its configured locale here, and words each issue with it: https://zod.dev/error-customization
function zodLocaleText(issue: Record<string, unknown>, input: unknown) {
  const config: unknown = Reflect.get(globalThis, "__zod_globalConfig")
  const word = isRecord(config) ? config.localeError : undefined
  if (typeof word !== "function") return undefined
  const text: unknown = Reflect.apply(word, undefined, [{ ...issue, input }])
  return isRecord(text) ? text.message : text
}

const zodTexts = [
  /^Invalid input(: |$)/u,
  /^Invalid (option|string|number|literal value|enum value|discriminator value)\b.*(expected|must)\b/iu,
  /^(Too big|Too small): expected /u,
  /^Unrecognized keys?\b/u,
  /^(Invalid|Required)$/u,
  /^Expected .+, received /u,
  /^(String|Number|Array|Set|Date|BigInt) must (be|contain) /u,
]
const uncodedTexts = [/^Invalid [^:]+: (Expected|Received) /u, /^Expected /u, / must be .+ \(was .+\)$/su]

function isValidatorText(issue: StandardSchemaV1.Issue, value: unknown) {
  const { message } = issue
  if (uncodedTexts.some((text) => text.test(message))) return true
  if (isRecord(issue) && issue.validator === true) return true
  if (!isRecord(issue) || typeof issue.code !== "string") return false
  return zodTexts.some((text) => text.test(message)) || message === zodLocaleText(issue, value)
}

function issuePath(issue: StandardSchemaV1.Issue) {
  if (!issue.path?.length) return FORM_ROOT
  return issue.path.map((segment) => String(typeof segment === "object" ? segment.key : segment)).join(".")
}

const ownValue = (record: unknown, key: string) =>
  isRecord(record) && Object.hasOwn(record, key) ? record[key] : undefined

function valueAt(values: unknown, path: string) {
  return path.split(".").reduce(ownValue, values)
}

/**
 * Gives a Standard Schema issue a stable code: a coded message (`formIssueMessage`) as its code and params, with no
 * `message`; `required` for an empty value; the known Zod and Valibot validators with their bounds; else `invalid`.
 * Its `message` is the one the schema's author wrote, `undefined` where the validator's own text would show.
 */
function issueFromSchema(issue: StandardSchemaV1.Issue, values?: unknown): FormIssue {
  const field = issuePath(issue)
  const coded = codedMessage(issue.message)
  if (coded) return { ...coded, field, message: undefined }
  const value = field === FORM_ROOT ? values : valueAt(values, field)
  const known =
    values !== undefined && isEmptyValue(value) && field !== FORM_ROOT
      ? { code: "required", params: {} }
      : isRecord(issue)
        ? vendorCode(issue, value)
        : undefined
  return {
    ...(known ?? { code: "invalid", params: {} }),
    field,
    message: isValidatorText(issue, value) ? undefined : issue.message,
  }
}

function issueFromInput(input: FormErrorInput, field: string): FormIssue {
  if (typeof input === "string") return { code: "server", field, params: {}, message: input }
  return { code: input.code, field, params: input.params ?? {}, message: input.message }
}

/** Throw it from `onSubmit`: its field errors go to their fields and its message to `FormRootError`. */
class FormServerError extends Error {
  fieldErrors: Record<string, FormErrorInput>
  code?: string
  params?: Record<string, unknown>

  constructor(message: FormErrorInput = "", fieldErrors: Record<string, FormErrorInput> = {}) {
    super(typeof message === "string" ? message : (message.message ?? message.code))
    this.name = "FormServerError"
    this.fieldErrors = fieldErrors
    if (typeof message !== "string") {
      this.code = message.code
      this.params = message.params
    }
  }
}

function isIssueList(value: unknown): value is readonly StandardSchemaV1.Issue[] {
  return Array.isArray(value) && value.every((item) => item && typeof item === "object" && "message" in item)
}

function isErrorInput(value: unknown): value is FormErrorInput {
  return typeof value === "string" || (isRecord(value) && typeof value.code === "string")
}

function fieldName(path: string) {
  return path.replace(/\[(\d+)\]/gu, ".$1")
}

function errorInputs(value: unknown): Record<string, FormErrorInput> | undefined {
  if (!isRecord(value)) return undefined
  const inputs: Record<string, FormErrorInput> = {}
  for (const [field, input] of Object.entries(value)) if (isErrorInput(input)) inputs[fieldName(field)] = input
  return inputs
}

function toIssueInput(issue: FormIssue): FormErrorInput {
  return { code: issue.code, params: issue.params, message: issue.message }
}

/**
 * Reads errors in any of the shapes `onSubmit` may throw: a `FormServerError`, `{ fieldErrors, message }`, a Standard
 * Schema issue list or `{ issues }`. Anything else returns `undefined`.
 */
function toFormErrors(error: unknown): FormErrors | undefined {
  if (error instanceof FormServerError) {
    const own = error.message === error.code ? undefined : error.message
    const message = error.code ? { code: error.code, params: error.params, message: own } : error.message
    return { fieldErrors: errorInputs(error.fieldErrors), message: message || undefined }
  }
  const issues = isIssueList(error) ? error : isRecord(error) && isIssueList(error.issues) ? error.issues : undefined
  if (issues) {
    const result: FormErrors = { fieldErrors: {} }
    for (const issue of issues) {
      const parsed = issueFromSchema(issue)
      if (parsed.field === FORM_ROOT) result.message ??= toIssueInput(parsed)
      else result.fieldErrors![parsed.field] ??= toIssueInput(parsed)
    }
    return result
  }
  if (error instanceof Error || !isRecord(error)) return undefined
  const fieldErrors = errorInputs(error.fieldErrors)
  const message = isErrorInput(error.message) ? error.message : undefined
  if (fieldErrors === undefined && message === undefined) return undefined
  return { fieldErrors, message }
}

/** react-hook-form's name for an error on the whole form rather than on one field. */
const FORM_ROOT = "root"

export {
  FORM_ROOT,
  FormServerError,
  createFormMessages,
  formIssueMessage,
  formMessagesEn,
  formMessagesEs,
  issueFromInput,
  issueFromSchema,
  issuePath,
  messageFrom,
  resolveFormMessage,
  toFormErrors,
}
export type { FormErrorInput, FormErrors, FormIssue, FormMessage, FormMessageDictionary, FormMessages }
