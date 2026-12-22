"use client"

import type { Option, ResolvedField } from "@eskais/app-sdk"
import { actionLabelsOf, notificationsScreenLabelsOf } from "@eskais/app-sdk"
import { useLabels } from "@eskais/app-sdk/react"
import { createParts } from "@ui-sdk/react/primitive"
import type { ComponentProps } from "react"
import { useFormState, useWatch } from "react-hook-form"

import { Checkbox, CheckboxIndicator } from "@/components/ui/checkbox"
import { useFormInstance } from "@/components/ui/form"
import { errorText, useFormContext } from "@/components/ui/form-context"
import { Label } from "@/components/ui/label"
import {
  notificationMatrixAgent,
  type NotificationMatrixHandle,
  type NotificationMatrixRow,
} from "@/components/ui/nav-notification-matrix-primitive"
import { isStringArray } from "@/lib/narrow"
import { cnState } from "@/lib/utils"

const { Root: MatrixRoot } = createParts(notificationMatrixAgent, { root: "div" })

const NotificationField = { toasts: "toasts", muted: "muted" } as const

type NotificationMatrixColumn = {
  /** The form value it edits: a channel's list of kinds, or `muted`. */
  key: string
  label: string
}

type NotificationMatrixLabels = {
  /** The table's name; the catalog's `notificationsScreen.kinds` by default. */
  table?: string
  /** The header over the kinds; the catalog's `notificationsScreen.kinds` by default. */
  kinds?: string
  /** A channel's box, "Mentions — Sound" by default. */
  cell?: (kind: string, channel: string) => string
  /** A kind's box in the Muted column; the catalog's `notificationsScreen.mute` by default. */
  mute?: (kind: string) => string
}

type NavNotificationMatrixProps = {
  kinds: readonly Option[]
  columns: readonly NotificationMatrixColumn[]
  /** Why no box can change, like a session that may not change the settings; every box is disabled with it. */
  locked?: string | undefined
  labels?: NotificationMatrixLabels
  className?: ComponentProps<typeof MatrixRoot>["className"]
}

type ChoiceField<T> = ResolvedField<T> & { options: readonly Option[] }

const isChoices = <T,>(field: ResolvedField<T> | undefined): field is ChoiceField<T> =>
  field !== undefined && field.multiple && Array.isArray(field.options)

const valuesOf = (options: readonly Option[]) => options.map((option) => option.value).join("\n")

/**
 * The fields of a `defineNotificationPreferences` with channels: its kinds, a column per channel shown and `muted`
 * last when it's shown. `undefined` for any other settings, and for preferences without channels.
 */
function notificationMatrixOf<T>(all: readonly ResolvedField<T>[], shown: readonly ResolvedField<T>[]) {
  const muted = all.find((field) => field.key === NotificationField.muted)
  if (!isChoices(muted) || !all.some((field) => field.key === NotificationField.toasts)) return undefined
  const kinds = valuesOf(muted.options)
  const channels = all.filter((field) => field.key !== NotificationField.toasts && field.key !== muted.key)
  if (channels.length === 0 || !channels.every((field) => isChoices(field) && valuesOf(field.options) === kinds))
    return undefined
  const inMatrix = new Set([muted.key, ...channels.map((field) => field.key)])
  const columns = [
    ...shown.filter((field) => inMatrix.has(field.key) && field.key !== muted.key),
    ...shown.filter((field) => field.key === muted.key),
  ]
  const labelled = columns.find(isChoices)
  if (!labelled || !columns.some((field) => field.key !== muted.key)) return undefined
  return {
    kinds: labelled.options,
    columns: columns.map((field) => ({ key: field.key, label: field.label })),
    keys: inMatrix,
  }
}

const listOf = (value: unknown): readonly string[] => (isStringArray(value) ? value : [])

const headCell = "table-cell px-inset-item py-inset-item align-middle font-medium text-muted-foreground"

/**
 * Notification preferences as a table: a row per kind, a column per channel and Muted last, a checkbox in each cell
 * named by its kind and channel. Inside a `Form`, it edits the form's values. On a narrow screen each kind stacks
 * into its own group. Agents read `cells()` and `setCell(kind, column, on)`, by value or label.
 */
function NavNotificationMatrix({ kinds, columns, locked, labels: own, className }: NavNotificationMatrixProps) {
  const catalog = useLabels(actionLabelsOf)
  const notificationsScreenLabels = useLabels(notificationsScreenLabelsOf)
  const form = useFormInstance()
  const { messages } = useFormContext("NavNotificationMatrix")
  const keys = columns.map((column) => column.key)
  const watched: readonly unknown[] = useWatch({ control: form.control, name: keys })
  const { errors } = useFormState({ control: form.control, name: keys })
  const chosen = new Map(columns.map((column, index) => [column.key, new Set(listOf(watched[index]))]))
  const kindsLabel = own?.kinds ?? notificationsScreenLabels.kinds
  const cellLabel = own?.cell ?? ((kind: string, channel: string) => `${kind} — ${channel}`)
  const muteLabel = own?.mute ?? notificationsScreenLabels.mute
  const isOn = (kind: string, column: string) => chosen.get(column)?.has(kind) === true

  const set = (kind: string, column: string, on: boolean) => {
    const current = new Set(listOf(form.getValues(column)))
    if (on) current.add(kind)
    else current.delete(kind)
    const next = kinds.map((option) => option.value).filter((value) => current.has(value))
    form.setValue(column, next, { shouldDirty: true, shouldTouch: true })
  }

  const handle: NotificationMatrixHandle = {
    refusal: catalog.refusal,
    kinds,
    columns: columns.map((column) => ({ value: column.key, label: column.label })),
    rows: () =>
      kinds.map((kind): NotificationMatrixRow => ({
        ...kind,
        on: Object.fromEntries(columns.map((column) => [column.key, isOn(kind.value, column.key)])),
      })),
    isOn,
    locked: () => locked,
    set,
  }

  const problems = columns.flatMap((column) => {
    const error = errors[column.key]
    if (!error) return []
    const text = errorText(error, column.key, column.label, messages)
    return text === "" ? [] : [{ key: column.key, text: `${column.label}: ${text}` }]
  })

  // Spec: ARIA table roles on boxes, so the semantics stay where a narrow screen stacks each kind as a group.
  return (
    <div data-slot="nav-notification-matrix-frame" className="flex flex-col gap-items">
      <MatrixRoot
        handle={handle}
        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- each kind stacks into a group on a narrow screen, which table elements lose their role for
        role="table"
        aria-label={own?.table ?? kindsLabel}
        className={cnState("table w-full border-collapse text-body narrow:flex narrow:flex-col", className)}
      >
        <div
          // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- each kind stacks into a group on a narrow screen, which table elements lose their role for
          role="row"
          data-slot="nav-notification-matrix-header"
          className="table-row border-b narrow:sr-only"
        >
          <div
            // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- each kind stacks into a group on a narrow screen, which table elements lose their role for
            role="columnheader"
            data-slot="nav-notification-matrix-corner"
            className={headCell}
          >
            {kindsLabel}
          </div>
          {columns.map((column) => (
            <div
              key={column.key}
              // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- each kind stacks into a group on a narrow screen, which table elements lose their role for
              role="columnheader"
              data-slot="nav-notification-matrix-channel"
              className={`${headCell} text-center`}
            >
              {column.label}
            </div>
          ))}
        </div>
        {kinds.map((kind) => (
          <div
            key={kind.value}
            // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- each kind stacks into a group on a narrow screen, which table elements lose their role for
            role="row"
            data-slot="nav-notification-matrix-row"
            data-muted={isOn(kind.value, NotificationField.muted) ? "" : undefined}
            className="table-row border-b last:border-0 narrow:flex narrow:flex-col narrow:gap-inline narrow:py-items"
          >
            <div
              // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- each kind stacks into a group on a narrow screen, which table elements lose their role for
              role="rowheader"
              data-slot="nav-notification-matrix-kind"
              className="table-cell px-inset-item py-inset-item align-middle font-medium in-data-muted:text-muted-foreground narrow:block narrow:px-0"
            >
              {kind.label}
            </div>
            {columns.map((column) => (
              <div
                key={column.key}
                // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- each kind stacks into a group on a narrow screen, which table elements lose their role for
                role="cell"
                data-slot="nav-notification-matrix-cell"
                className="table-cell px-inset-item py-inset-item text-center align-middle narrow:block narrow:p-0 narrow:text-start"
              >
                <Label className="font-normal">
                  <Checkbox
                    checked={isOn(kind.value, column.key)}
                    onCheckedChange={(checked) => {
                      set(kind.value, column.key, checked === true)
                    }}
                    disabled={locked !== undefined}
                    aria-label={
                      column.key === NotificationField.muted
                        ? muteLabel(kind.label)
                        : cellLabel(kind.label, column.label)
                    }
                  >
                    <CheckboxIndicator />
                  </Checkbox>
                  <span
                    aria-hidden="true"
                    data-label={column.label}
                    // oxlint-disable-next-line shadcn/no-arbitrary-values -- generated text, so agents that match a box by its row's words don't read every column's name
                    className="hidden narrow:inline narrow:before:content-[attr(data-label)]"
                  />
                </Label>
              </div>
            ))}
          </div>
        ))}
      </MatrixRoot>
      {problems.map((problem) => (
        <p key={problem.key} data-slot="nav-notification-matrix-error" className="text-body-sm text-destructive">
          {problem.text}
        </p>
      ))}
    </div>
  )
}

export { NavNotificationMatrix, notificationMatrixOf }
export type { NavNotificationMatrixProps, NotificationMatrixColumn, NotificationMatrixLabels }
