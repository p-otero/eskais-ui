import type { DataLabels } from "../core/data-labels.ts"
import type { ServiceError, ServiceFieldError } from "../core/errors.ts"
import { SignInCode } from "./backend-session.ts"

export type SignInErrors = {
  /** For the form as a whole; `undefined` when the fields say it all. */
  form: string | undefined
  /** By field path: `email`, `password`. */
  fields: Readonly<Record<string, string>>
}

export const SignInField = { email: "email", password: "password" } as const
export type SignInField = (typeof SignInField)[keyof typeof SignInField]

function fieldText(field: ServiceFieldError, labels: DataLabels["session"]) {
  if (field.code === SignInCode.unknownEmail) return labels.unknownAccount
  if (field.code === SignInCode.required)
    return field.path === SignInField.password ? labels.passwordRequired : labels.emailRequired
  return field.message
}

/**
 * Words a sign-in failure in the reader's language: `required`, `unknown_email` and `invalid_credentials` from the
 * catalog's `session`, any other field error as the backend wrote it, and anything else as `otherwise`, which is
 * usually `useErrorText()` of the error.
 */
export function signInErrors(error: ServiceError, labels: DataLabels["session"], otherwise: string): SignInErrors {
  const fields = Object.fromEntries((error.fields ?? []).map((field) => [field.path, fieldText(field, labels)]))
  if (Object.keys(fields).length > 0) return { form: undefined, fields }
  const form = error.code === SignInCode.invalidCredentials ? labels.wrongCredentials : otherwise
  return { form, fields }
}
