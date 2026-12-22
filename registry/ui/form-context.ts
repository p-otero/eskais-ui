"use client"

import { standardSchemaResolver } from "@hookform/resolvers/standard-schema"
import type { StandardSchemaV1 } from "@standard-schema/spec"
import type { PasswordInputController } from "@ui-sdk/react/password-input"
import { createContext, useContext } from "react"
import type { FieldError, FieldErrors, FieldValues, Resolver, UseFormReturn } from "react-hook-form"

import type { FieldLabelPlacement } from "@/components/ui/field"
import {
  type FormErrorInput,
  type FormIssue,
  FormIssueCode,
  type FormMessages,
  issueFromInput,
  issueFromSchema,
  issuePath,
  messageFrom,
  resolveFormMessage,
} from "@/components/ui/form-messages"
import { assumeType, isRecord } from "@/lib/narrow"

type SubmitInterceptor = {
  /** `false` stops the submit before validation. */
  beforeSubmit?: () => boolean | Promise<boolean>
  onInvalid?: (errors: FieldErrors) => void
  onError?: (error: unknown) => void
}

type ServerAnswer = { error: FormErrorInput; holder: unknown; value: unknown; secret: boolean }

type ServerAnswers = Map<string, ServerAnswer>

type FormContextValue = {
  form: UseFormReturn
  messages?: FormMessages
  labelPlacement?: FieldLabelPlacement
  isPending: boolean
  disabled: boolean
  fields: Map<string, string | undefined>
  /** The sensitive fields, by name: read into the form's values only for a submit or a step's validation. */
  secrets: Map<string, PasswordInputController>
  /** What the server said of each field, while the field keeps the value it refused. */
  answers: ServerAnswers
  setRoot: (root: HTMLElement | null) => void
  setConfirm: (confirm: boolean) => void
  /** While `true`, submits are held. */
  setBlocked: (blocked: boolean) => void
  /** Why submits are held, for an agent's refused submit; `undefined` when nothing says. */
  setBlockedReason: (reason: string | undefined) => void
  /** What the form still loads before it can be sent, in words; `undefined` when nothing. */
  waiting: string | undefined
  /** Holds submits while a part of the form loads. */
  setWaiting: (reason: string | undefined) => void
  setInterceptor: (interceptor: SubmitInterceptor | null) => void
  /** Puts an error in any shape `onSubmit` may throw on its fields and the root error. */
  applyError: (error: unknown) => void
  /** Moves focus to the first invalid field, or the root error, after the next render. */
  requestFocus: () => void
  /** Whether the schema rejects this field when it is empty; `false` when that can't be told synchronously. */
  requires: (name: string) => boolean
  requiredLabel?: string
}

const FormContext = createContext<FormContextValue | null>(null)

const quietly = { shouldDirty: false, shouldValidate: false, shouldTouch: false }

/** Copies each sensitive field's value into the form's values, for validation and the submit that follows. */
function loadSecrets(form: UseFormReturn, secrets: Map<string, PasswordInputController>) {
  for (const [name, controller] of secrets) form.setValue(name, controller.getValue(), quietly)
}

/** Empties the sensitive fields in the form's values; their controls keep what's typed. */
function forgetSecrets(form: UseFormReturn, secrets: Map<string, PasswordInputController>) {
  for (const name of secrets.keys()) form.setValue(name, "", quietly)
}

/** Empties the sensitive controls themselves, after a submit succeeds or the form resets. */
function clearSecrets(secrets: Map<string, PasswordInputController>) {
  for (const controller of secrets.values()) controller.clear()
}

function emptyLike(value: unknown) {
  if (value === null) return null
  if (typeof value === "string") return ""
  if (Array.isArray(value)) return []
  if (typeof value === "boolean") return false
  return undefined
}

function withValueAt(values: unknown, path: string[], value: unknown): unknown {
  const [key, ...rest] = path
  if (key === undefined) return value
  const source: Record<string, unknown> = isRecord(values) ? values : {}
  const copy: object = Array.isArray(source) ? [...source] : { ...source }
  Reflect.set(copy, key, withValueAt(source[key], rest, value))
  return copy
}

/**
 * A field is required when emptying it alone gives it an issue. Needs a synchronous schema that reports every issue
 * (Zod, Valibot, ArkType); an async one marks nothing.
 */
function requiredProbe(schema: StandardSchemaV1, defaults: unknown) {
  const cache = new Map<string, boolean>()
  return (name: string) => {
    const known = cache.get(name)
    if (known !== undefined) return known
    const path = name.split(".")
    const values = withValueAt(defaults, path, emptyLike(valueAt(defaults, path)))
    let required = false
    try {
      const result = schema["~standard"].validate(values)
      if (!(result instanceof Promise)) required = (result.issues ?? []).some((issue) => issuePath(issue) === name)
    } catch {
      required = false
    }
    cache.set(name, required)
    return required
  }
}

const ownValue = (record: unknown, key: string) =>
  isRecord(record) && Object.hasOwn(record, key) ? record[key] : undefined

function valueAt(values: unknown, path: string[]) {
  return path.reduce(ownValue, values)
}

const holderOf = (values: unknown, path: string[]) => (path.length > 1 ? valueAt(values, path.slice(0, -1)) : undefined)

/** Keeps the server's words for a field beside the value it refused; a secret's value is never kept. */
function rememberAnswer(answers: ServerAnswers, name: string, error: FormErrorInput, values: unknown, secret: boolean) {
  const path = name.split(".")
  answers.set(name, {
    error,
    holder: holderOf(values, path),
    value: secret ? undefined : valueAt(values, path),
    secret,
  })
}

function pruneAnswers(answers: ServerAnswers, values: unknown) {
  for (const [name, answer] of answers) {
    const path = name.split(".")
    const same = holderOf(values, path) === answer.holder
    if (!same || !(answer.secret || Object.is(valueAt(values, path), answer.value))) answers.delete(name)
  }
}

function useFormContext(part: string) {
  const context = useContext(FormContext)
  if (!context) throw new Error(`${part} must be inside a Form.`)
  return context
}

type IssueError = FieldError & { params?: Record<string, unknown> }

/** A field's error, or the form's root error. */
type ErrorLike = { type?: string | number; message?: string; params?: Record<string, unknown> }

function errorAt(errors: Record<string, unknown>, path: string) {
  const found = path.split(".").reduce(ownValue, errors)
  return isRecord(found) ? found : undefined
}

/**
 * `standardSchemaResolver`, plus each issue's code and params on its error, so messages translate from codes. A value
 * the server already refused keeps the server's words.
 */
function issueResolver(schema: StandardSchemaV1, answers: ServerAnswers): Resolver<FieldValues, unknown> {
  let issues: readonly StandardSchemaV1.Issue[] = []
  const capture = (result: StandardSchemaV1.Result<unknown>) => {
    issues = result.issues ?? []
    return result
  }
  const watched: StandardSchemaV1 = {
    "~standard": {
      ...schema["~standard"],
      validate: (value) => {
        const result = schema["~standard"].validate(value)
        return result instanceof Promise ? result.then(capture) : capture(result)
      },
    },
  }
  // Workaround: standardSchemaResolver takes its generics from declared types an untyped Standard Schema doesn't carry.
  const resolve = standardSchemaResolver(assumeType<StandardSchemaV1<FieldValues, FieldValues>>(watched))
  return async (values, context, options) => {
    const result = await resolve(values, context, options)
    const seen = new Set<string>()
    for (const issue of issues) {
      const path = issuePath(issue)
      if (seen.has(path)) continue
      seen.add(path)
      const error = errorAt(result.errors, path)
      if (!error) continue
      const parsed = issueFromSchema(issue, values)
      error.type = parsed.code
      error.params = parsed.params
      error.message = parsed.message
    }
    pruneAnswers(answers, values)
    for (const [name, answer] of answers) {
      const error = errorAt(result.errors, name)
      if (error?.type !== undefined) Object.assign(error, toFieldError(answer.error))
    }
    return result
  }
}

function toFieldError(input: FormErrorInput): IssueError {
  const issue = issueFromInput(input, "")
  return { type: issue.code, message: issue.message, params: issue.params }
}

function issueFromError(error: ErrorLike, field: string, label?: string): FormIssue {
  return {
    code: error.type ? String(error.type) : "invalid",
    field,
    label,
    params: error.params ?? {},
    message: error.message,
  }
}

/**
 * `messages` are the form's; the field's `own` win over what the server or the schema wrote, except a dictionary's
 * `invalid`, which says less than any sentence written for the issue.
 */
function errorText(
  error: ErrorLike,
  field: string,
  label: string | undefined,
  messages: FormMessages | undefined,
  own?: FormMessages,
) {
  const issue = issueFromError(error, field, label)
  const vague = issue.code === FormIssueCode.invalid && Boolean(issue.message) && typeof own !== "function"
  return (vague ? undefined : messageFrom(own, issue)) ?? resolveFormMessage(issue, messages)
}

export {
  FormContext,
  clearSecrets,
  errorAt,
  errorText,
  forgetSecrets,
  issueResolver,
  loadSecrets,
  rememberAnswer,
  requiredProbe,
  toFieldError,
  useFormContext,
}
export type { ErrorLike, FormContextValue, IssueError, ServerAnswers, SubmitInterceptor }
