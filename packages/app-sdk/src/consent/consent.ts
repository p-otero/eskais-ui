import type { DataLabels } from "../core/data-labels.ts"
import { isRecord, isString } from "../core/guards.ts"
import { refuse, type Allowed } from "../core/refusal.ts"
import { dataLabelsEn } from "../core/data-labels.ts"
import { dataLabelsOf } from "../i18n/labels.ts"
import { lookup, resolveText, type Locale, type Text } from "../i18n/locale.ts"
import { issuePath, type StandardIssue, type StandardResult, type StandardSchema } from "../resource/schema.ts"

/** What a form submits for an accepted document: which one, which version, and when. */
export type ConsentRecord = { readonly document: string; readonly version: string; readonly acceptedAt: string }

/** The code a consent's schema issue carries, for a form's `messages`: `consent.required`, with `{ document }`. */
export const ConsentIssue = { required: "consent.required" } as const
export type ConsentIssue = (typeof ConsentIssue)[keyof typeof ConsentIssue]

export type ConsentOptions = {
  /** The document's id: `terms`, `privacy`. */
  document: string
  /** The version a person accepts; a record of another version doesn't count. */
  version: string
  /** Whether the form can't go on without it. Default true. */
  required?: boolean
  /** The document's name in the checkbox: `consents.<document>` in the locale by default, or the id. */
  title?: Text
  /** Where the document is read: the link in the checkbox's text. */
  href: string
  /** The form field that holds the record; the document's id by default. */
  field?: string
}

export type ConsentCheckOptions = { locale?: Locale | undefined; labels?: DataLabels | undefined }

export type Consent = {
  readonly document: string
  readonly version: string
  readonly required: boolean
  readonly href: string
  readonly field: string
  readonly options: ConsentOptions
  title(locale?: Locale): string
  /** The record to submit, accepted now or at `at`. */
  accept(at?: Date): ConsentRecord
  isAccepted(value: unknown): value is ConsentRecord
  /** Refuses with the catalog's `consent.required` when it's required and `value` isn't this version's record. */
  check(value: unknown, options?: ConsentCheckOptions): Allowed
  /**
   * The field's Standard Schema: this version's record, or `null` when it isn't required. Its issue's message is the
   * code `consent.required` with `{ document }`, which `consentMessages` from the `consent-field` block words.
   */
  readonly schema: StandardSchema<unknown, ConsentRecord | null>
}

/** A versioned legal acceptance: a checkbox that links its document and submits `{ document, version, acceptedAt }`. */
export function defineConsent(options: ConsentOptions): Consent {
  const required = options.required ?? true
  const issue = `${ConsentIssue.required}|${JSON.stringify({ document: options.document })}`
  const title = (locale?: Locale) =>
    resolveText(options.title, locale) ?? lookup(locale, `consents.${options.document}`) ?? options.document
  const isAccepted = (value: unknown): value is ConsentRecord =>
    isRecord(value) &&
    value.document === options.document &&
    value.version === options.version &&
    isString(value.acceptedAt)
  return {
    document: options.document,
    version: options.version,
    required,
    href: options.href,
    field: options.field ?? options.document,
    options,
    title,
    accept: (at = new Date()) => ({
      document: options.document,
      version: options.version,
      acceptedAt: at.toISOString(),
    }),
    isAccepted,
    check(value, { locale, labels } = {}) {
      if (!required || isAccepted(value)) return true
      const words = labels ?? (locale ? dataLabelsOf(locale) : dataLabelsEn)
      return refuse(words.consent.required(title(locale)))
    },
    schema: {
      "~standard": {
        version: 1,
        vendor: "app-sdk",
        validate(value) {
          if (isAccepted(value)) return { value }
          if (!required) return { value: null }
          return { issues: [{ message: issue }] }
        },
      },
    },
  }
}

/**
 * A form's schema with its consents: `schema` checks the other fields (any Standard Schema, or none), each consent
 * its own field, and the parsed values keep the accepted records (`null` for an optional one left unchecked).
 */
export function withConsents(
  schema: StandardSchema | undefined,
  consents: readonly Consent[],
): StandardSchema<Record<string, unknown>, Record<string, unknown>> {
  const fields = consents.map((consent) => consent.field)
  return {
    "~standard": {
      version: 1,
      vendor: "app-sdk",
      validate(value) {
        const record = isRecord(value) ? value : {}
        const own: StandardIssue[] = []
        const accepted: Record<string, unknown> = {}
        for (const consent of consents) {
          const result = consent.schema["~standard"].validate(record[consent.field])
          if (result instanceof Promise) continue
          if (result.issues === undefined) accepted[consent.field] = result.value
          else own.push(...result.issues.map((issue) => ({ message: issue.message, path: [consent.field] })))
        }
        const settle = (result: StandardResult<unknown> | undefined): StandardResult<Record<string, unknown>> => {
          const issues = [...(result?.issues ?? []).filter((issue) => !fields.includes(issuePath(issue))), ...own]
          if (issues.length > 0) return { issues }
          const parsed = result && "value" in result ? result.value : undefined
          return { value: { ...(isRecord(parsed) ? parsed : record), ...accepted } }
        }
        const result = schema?.["~standard"].validate(record)
        return result instanceof Promise ? result.then(settle) : settle(result)
      },
    },
  }
}
