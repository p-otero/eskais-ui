"use client"

import {
  failedError,
  FieldKind,
  formSchemaOf,
  FormStage,
  isEditConflict,
  refusalReason,
  RefusalSubject,
  refusedError,
  refuseUnknown,
  ResourceAction,
  unavailableError,
  validate,
  valueAt,
  type DataLabels,
  type Locale,
  type Resource,
  type ResolvedField,
  type Session,
} from "@eskais/app-sdk"
import { useResourceLayer, useResourceMutations } from "@eskais/app-sdk/react"
import { useMemo } from "react"

import type { ResourceViewCells } from "@/components/ui/resource-view-agent"
import { issueFromSchema, resolveFormMessage, type FormIssue } from "@/components/ui/form-messages"
import { isOneOf, isRecord, stringOf } from "@/lib/narrow"

const editableKinds = [
  FieldKind.text,
  FieldKind.textarea,
  FieldKind.email,
  FieldKind.number,
  FieldKind.currency,
] as const

const numericKinds = [FieldKind.number, FieldKind.currency] as const

/** Why an edit of a cell didn't save: not allowed, a value the checks refuse, a newer version saved, the service. */
const CellFailure = {
  unavailable: "unavailable",
  invalid: "invalid",
  conflict: "conflict",
  failed: "failed",
} as const
type CellFailure = (typeof CellFailure)[keyof typeof CellFailure]

class CellEditError extends Error {
  readonly kind: CellFailure

  constructor(kind: CellFailure, message: string, cause?: unknown) {
    super(message, { cause })
    this.kind = kind
    this.name = "CellEditError"
  }
}

type CellRefusal = {
  field?: undefined
  reason: string
  /** A reason a person reads on the cell (the session can't update the record), not a column that never edits. */
  shown: boolean
}

type CellCheck<T> = { field: ResolvedField<T>; reason?: undefined; shown?: undefined } | CellRefusal

type CellEditor<T> = {
  /** The columns that edit in place. */
  keys: ReadonlySet<string>
  /** The field that edits the cell, or why the session (the person's, or the agent's given here) can't edit it. */
  check: (row: T, key: string, as?: Session) => CellCheck<T>
  /** The text the editor starts from. */
  text: (row: T, key: string) => string
  /** Why `text` can't be saved in the field, checked as it's typed: empty when required, out of range. */
  issue: (field: ResolvedField<T>, text: string) => string | undefined
  /**
   * Checks the value with the resource's schema, then saves it through the update op: every cached copy shows it at
   * once and goes back if the save fails. Fails with a `CellEditError` that says why.
   */
  save: (row: T, key: string, value: unknown, as?: Session) => Promise<T>
  /** Turns typed text into the field's value: a number for a number or currency (text that isn't one stays, for the schema to refuse), `null` for empty. */
  parse: (field: ResolvedField<T>, text: string) => unknown
}

function textOf(value: unknown) {
  if (value === undefined || value === null) return ""
  return stringOf(value)
}

/**
 * Edits a table's cells in place, for the columns in `keys` whose field is text, a textarea, an email, a number or a
 * currency. People and agents go through the same checks: `update` on the record, the field's `readOnly`, its own
 * limits and the resource's schema.
 */
function useResourceCellEdit<T, Id, F>(resourceProp: Resource<T, Id, F>, keys: readonly string[]) {
  const { session, labels, errors, i18n, resource } = useResourceLayer(resourceProp)
  const mutations = useResourceMutations(resource)
  return useMemo((): CellEditor<T> | undefined => {
    if (keys.length === 0) return undefined
    const fields = new Map(
      resource
        .fields(FormStage.edit)
        .filter((field) => keys.includes(field.key) && isOneOf(editableKinds, field.kind))
        .map((field) => [field.key, field]),
    )
    const message = (field: ResolvedField<T>, issue: Omit<FormIssue, "field" | "label">) =>
      resolveFormMessage({ ...issue, field: field.key, label: field.label }, labels.issues)
    const parse = (field: ResolvedField<T>, text: string): unknown => {
      const trimmed = text.trim()
      if (isOneOf(numericKinds, field.kind)) {
        const number = Number(trimmed)
        if (trimmed === "") return null
        return Number.isFinite(number) ? number : trimmed
      }
      if (field.kind === FieldKind.email) return trimmed
      return text
    }
    const issue = (field: ResolvedField<T>, text: string) => {
      const value = parse(field, text)
      if (value === null || value === "")
        return field.required ? message(field, { code: "required", params: {} }) : undefined
      if (typeof value !== "number") return undefined
      if (field.min !== undefined && value < field.min)
        return message(field, { code: "min", params: { min: field.min } })
      if (field.max !== undefined && value > field.max)
        return message(field, { code: "max", params: { max: field.max } })
      return undefined
    }
    const check = (row: T, key: string, as = session): CellCheck<T> => {
      const field = fields.get(key)
      if (!field) return { reason: refuseUnknown(RefusalSubject.editableColumn, key, i18n).reason, shown: false }
      const refused = refusalReason(
        resource.check(ResourceAction.update, row, { session: as, notAllowed: labels.notAllowed }),
      )
      if (refused !== undefined) return { reason: refused, shown: true }
      if (field.readOnly(row, { row, values: row, session: as }))
        return { reason: labels.refusals.fieldReadOnly, shown: false }
      return { field }
    }
    const save = async (row: T, key: string, value: unknown, as = session) => {
      const checked = check(row, key, as)
      if (!checked.field) throw new CellEditError(CellFailure.unavailable, checked.reason)
      const values = { ...(isRecord(row) ? row : {}), [key]: value }
      const schema = formSchemaOf(resource, FormStage.edit, [key])
      const result = schema ? await validate(schema, values) : { value: values }
      if (result.issues !== undefined) {
        const [first] = result.issues
        const text = first ? resolveFormMessage(issueFromSchema(first, values), labels.issues) : ""
        throw new CellEditError(CellFailure.invalid, text)
      }
      const output = isRecord(result.value) ? result.value : values
      try {
        return await mutations.update(resource.idOf(row), resource.inputOf({ [key]: output[key] }), {
          optimistic: true,
          version: resource.versionOf(row),
          base: row,
          session: as,
        })
      } catch (error) {
        const text = errors.text(errors.classify(error), i18n, labels.errors)
        throw new CellEditError(isEditConflict(error) ? CellFailure.conflict : CellFailure.failed, text, error)
      }
    }
    return {
      keys: new Set(fields.keys()),
      check,
      text: (row, key) => textOf(valueAt(row, key)),
      issue,
      save,
      parse,
    }
  }, [resource, keys, session, labels, errors, i18n, mutations])
}

type CellAgent = {
  labels: Pick<DataLabels, "refusal" | "refusals">
  locale: Locale
  /** The agent's, from `useAgentSession`. */
  session: Session | undefined
}

function agentError(error: unknown, { refusal, refusals }: CellAgent["labels"]) {
  if (!(error instanceof CellEditError)) return error
  switch (error.kind) {
    case CellFailure.unavailable:
      return unavailableError("editCell", error.message, refusal)
    case CellFailure.invalid:
      return new Error(`editCell isn't valid: ${error.message}`)
    case CellFailure.conflict:
      return refusedError("editCell", refusals.recordChanged, refusal)
    case CellFailure.failed:
      return failedError("editCell", error.message, error.cause)
  }
}

/** `editCell` for agents over the rows on the page: the same checks and save as a person's edit, failing with why. */
function cellsForAgents<T>(
  editor: CellEditor<T>,
  rows: readonly T[],
  idOf: (row: T) => string,
  { labels, locale, session }: CellAgent,
): ResourceViewCells {
  const rowOf = (id: string) => rows.find((row) => idOf(row) === id)
  const noRow = (id: string) => refuseUnknown(RefusalSubject.record, id, locale).reason
  return {
    check(id, key) {
      const row = rowOf(id)
      return row === undefined ? noRow(id) : editor.check(row, key, session).reason
    },
    async edit(id, key, given) {
      const row = rowOf(id)
      const field = row === undefined ? undefined : editor.check(row, key, session).field
      if (row === undefined || !field) throw unavailableError("editCell", noRow(id), labels.refusal)
      const issue = editor.issue(field, textOf(given))
      if (issue !== undefined) throw new Error(`editCell isn't valid: ${issue}`)
      try {
        return await editor.save(row, key, typeof given === "string" ? editor.parse(field, given) : given, session)
      } catch (error) {
        throw agentError(error, labels)
      }
    },
  }
}

export { CellEditError, CellFailure, cellsForAgents, useResourceCellEdit }
export type { CellCheck, CellEditor }
