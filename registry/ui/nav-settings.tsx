"use client"

import { DecisionKind, FormLayout, type Decision, type Locale, type ResolvedField } from "@eskais/app-sdk"
import { fieldsSchema, lookup, settingsFields, settingsTitle } from "@eskais/app-sdk/blocks"
import { dataLabelsOf, settingsScreenLabelsOf } from "@eskais/app-sdk"
import { type Settings } from "@eskais/app-sdk/settings"
import { useDataLayer, useErrorText, useLabels } from "@eskais/app-sdk/react"
import { useSettings } from "@eskais/app-sdk/settings/react"
import { createParts } from "@ui-sdk/react/primitive"
import { useMemo, useState } from "react"

import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { withKindControls } from "@/components/ui/field-kind-controls"
import { Form, FormActions, FormRootError, FormServerError } from "@/components/ui/form"
import {
  NavNotificationMatrix,
  notificationMatrixOf,
  type NotificationMatrixLabels,
} from "@/components/ui/nav-notification-matrix"
import { navSettingsAgent, type NavSettingsHandle } from "@/components/ui/nav-settings-primitive"
import { ConflictAlert } from "@/components/ui/resource-conflict-alert"
import { ResourceFields } from "@/components/ui/resource-fields"
import { toast } from "@/components/ui/toast"
import { permitted } from "@/components/ui/resource-kit"
import { cn } from "@/lib/utils"

function decisionReason(decision: Decision): string | undefined {
  return decision.kind === DecisionKind.allowed ? undefined : decision.reason
}

const { Root: SettingsRoot } = createParts(navSettingsAgent, { root: "div" })

type Field = ResolvedField<Record<string, unknown>>

function localized(fields: readonly Field[], key: string, locale: Locale | undefined): Field[] {
  const text = (path: string) => lookup(locale, `settings.${key}.${path}`)
  return fields.map((field) => {
    const description = text(`descriptions.${field.key}`) ?? field.description
    const options = field.options
    return {
      ...field,
      label: text(`fields.${field.key}`) ?? field.label,
      ...(description === undefined ? {} : { description }),
      ...(options === undefined || typeof options === "function"
        ? {}
        : {
            options: options.map((option) => ({
              ...option,
              label: text(`values.${field.key}.${option.value}`) ?? text(`values.${option.value}`) ?? option.label,
            })),
          }),
    }
  })
}

type NavSettingsProps<Values> = {
  settings: Settings<Values>
  /** Which fields show, in order; every field of the schema by default. */
  fields?: readonly string[]
  layout?: FormLayout
  /** Words for a notification preferences' matrix that the catalog doesn't give, like each box's name. */
  notificationLabels?: NotificationMatrixLabels
  className?: string
}

/**
 * A settings screen from a `defineSettings` schema and its `fields`, a server's field errors at their fields, worded by the catalog's `settings.<key>`: an option by
 * `values.<field>.<value>`, else `values.<value>` for every field that lists it. App-wide settings the
 * session may not change are read-only with why. Notification preferences with channels show as a
 * `NavNotificationMatrix`. Agents read `values()` and `set({ … })` through the settings' group.
 */
function NavSettings<Values>({
  settings,
  fields: chosen,
  layout = FormLayout.stack,
  notificationLabels,
  className,
}: NavSettingsProps<Values>) {
  const { locale, errors, session } = useDataLayer()
  const labels = useLabels(dataLabelsOf)
  const settingsScreenLabels = useLabels(settingsScreenLabelsOf)
  const errorText = useErrorText()
  const state = useSettings(settings)
  const title = settingsTitle(settings, locale)
  const all = useMemo(
    () => withKindControls(permitted(settingsFields(settings, locale), session)),
    [settings, locale, session],
  )
  const picked = chosen ? chosen.flatMap((key) => all.filter((field) => field.key === key)) : all
  const shown = localized(picked, settings.id, locale)
  const keys = shown.map((field) => field.key)
  const matrix = notificationMatrixOf(all, shown)
  const inForm = matrix ? shown.filter((field) => !matrix.keys.has(field.key)) : shown
  const schema = fieldsSchema(settings.options.schema, keys)
  const current: unknown = state.values
  const values: Record<string, unknown> =
    typeof current === "object" && current !== null ? Object.fromEntries(Object.entries(current)) : {}
  const defaultValues = Object.fromEntries(keys.map((key) => [key, values[key]]))
  const denied = state.decision.kind === DecisionKind.allowed ? undefined : state.decision.reason
  const asking = { session, notAllowed: labels.notAllowed }
  const [reloads, setReloads] = useState(0)

  const handle: NavSettingsHandle = {
    refusal: labels.refusal,
    values: () => values,
    set(input) {
      const why = decisionReason(settings.checkApply(input, asking))
      if (why === undefined) void settings.apply(input, asking)
      return why
    },
  }

  const submit = async (input: Record<string, unknown>) => {
    const done = await settings.apply(input, asking)
    if (done.kind === DecisionKind.allowed) {
      toast.success(settingsScreenLabels.saved)
      return
    }
    const { error: failure, conflict } = settings.getSnapshot()
    if (conflict) throw new FormServerError()
    if (!failure) throw new FormServerError(done.reason)
    const texts = Object.entries(
      errors.fieldTexts(failure, locale, (path) => shown.find((field) => field.key === path)?.label),
    )
    const atFields = Object.fromEntries(texts.filter(([path]) => keys.includes(path)))
    const elsewhere = texts.length === 0 || Object.keys(atFields).length < texts.length
    throw new FormServerError(elsewhere ? errorText(errors.classify(failure)) : "", atFields)
  }

  const reload = async () => {
    await state.reload()
    setReloads((count) => count + 1)
  }

  const saveAnyway = async () => {
    const done = await state.saveAnyway()
    if (done.kind === DecisionKind.allowed) toast.success(settingsScreenLabels.saved)
    else toast.error(labels.failed, { description: done.reason })
  }

  return (
    <SettingsRoot handle={handle} aria-label={title} className={cn("flex flex-col gap-group", className)}>
      {denied === undefined ? null : (
        <Alert tone="info">
          <AlertDescription>{denied}</AlertDescription>
        </Alert>
      )}
      {state.conflict ? (
        <ConflictAlert
          title={settingsScreenLabels.changed}
          onReload={() => void reload()}
          onSaveAnyway={saveAnyway}
          pending={state.isPending}
        />
      ) : null}
      <Form
        key={`${state.loaded ? "stored" : "defaults"}:${String(reloads)}`}
        messages={labels.issues}
        schema={schema}
        defaultValues={defaultValues}
        onSubmit={submit}
        label={title}
        className="flex flex-col gap-group"
      >
        <ResourceFields
          fields={inForm}
          context={{ row: undefined, disabled: denied !== undefined, schema }}
          grid={layout === FormLayout.grid}
        />
        {matrix ? (
          <NavNotificationMatrix
            kinds={matrix.kinds}
            columns={matrix.columns}
            locked={denied}
            {...(notificationLabels === undefined ? {} : { labels: notificationLabels })}
          />
        ) : null}
        <FormRootError />
        {denied === undefined ? (
          <FormActions
            labels={{ submit: labels.save }}
            secondaryAction={
              <Button
                type="button"
                variant="ghost"
                data-agent-confirm={settingsScreenLabels.reset}
                onClick={() => void settings.reset(asking)}
              >
                {settingsScreenLabels.reset}
              </Button>
            }
          />
        ) : null}
      </Form>
    </SettingsRoot>
  )
}

export { NavSettings }
export type { NavSettingsProps }
