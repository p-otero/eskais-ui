"use client"

import {
  actionDefaults,
  actionFields,
  ActionTargetKind,
  amountsSchema,
  FormOutcome,
  isRefusal,
  isStandardSchema,
  storedValues,
  withoutTransientSchema,
  type ActionTarget,
  type AnyAction,
  type FieldTextOptions,
  type Locale,
  type ResolvedField,
  type StandardSchema,
} from "@eskais/app-sdk"
import {
  useActionForm,
  useDataLayer,
  useLabels,
  useLocalized,
  type UseActionFormOptions,
  type ActionFormState,
  type ActionFormSubmit,
} from "@eskais/app-sdk/react"
import { createParts } from "@ui-sdk/react/primitive"
import { useMemo, useRef, useState, type ReactNode } from "react"

import { actionForm, type ActionFormHandle } from "@/components/ui/resource-action-form-primitive"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button, type ButtonLookProps } from "@/components/ui/button"
import {
  Form,
  FormActions,
  FormRootError,
  FormServerError,
  useFormInstance,
  type FormErrorInput,
} from "@/components/ui/form"
import { errorText } from "@/components/ui/form-context"
import { FormDialog } from "@/components/ui/form-dialog"
import { ResourceFields } from "@/components/ui/resource-fields"
import { targetRow } from "@/components/ui/resource-kit"
import { toast } from "@/components/ui/toast"
import { isRecord } from "@/lib/narrow"
import { cn } from "@/lib/utils"

const { Root: ActionFormRoot } = createParts(actionForm, { root: "div" })

type Values = Record<string, unknown>

type ActionFormBaseProps = {
  action: AnyAction
  /** The row or rows it runs on; none (a global action) by default. */
  target?: ActionTarget<unknown>
  /** The values it opens with, and goes back to after a submit that's done, over the action's own `defaults`. */
  defaults?: Values
  /** The fields to show, by key: all of the input schema's by default. */
  fields?: readonly string[]
  /** Fields of its own instead of the input schema's, as `FormField`s. */
  children?: ReactNode
  labels?: { /** The action's `confirm.confirmLabel`, else its label, by default. */ submit?: string }
  /** An answer that isn't done keeps the form open with its message and, with `retry`, a button to go on. */
  partial?: UseActionFormOptions<unknown>["partial"]
  /** Values for a code's message the server doesn't send: a setting's maximum. */
  values?: FieldTextOptions["values"]
  /** After a submit that's done, with what the action returned. */
  onDone?: (result: unknown) => void
}

type ActionFormProps = ActionFormBaseProps & {
  /** The form's accessible name; the action's label by default. */
  label?: string
  /** Puts the defaults back after a submit that's done; `true` by default. */
  resetOnDone?: boolean
  className?: string
}

type ActionFormDialogProps = ActionFormBaseProps & {
  /** Content of the button that opens it; leave it out to open it through `open`. */
  trigger?: ReactNode
  triggerVariant?: ButtonLookProps["variant"]
  open?: boolean
  onOpenChange?: (open: boolean) => void
  /** Shows the success sentence; a toast by default. */
  onSuccess?: (result: unknown, message: string | undefined) => void
  title?: string
  description?: string
}

const noTarget: ActionTarget<unknown> = { kind: ActionTargetKind.none }

function useInputFields(
  action: AnyAction,
  picked: readonly string[] | undefined,
  target: ActionTarget<unknown>,
): ResolvedField<Values>[] {
  const { session } = useDataLayer()
  const row = targetRow(target)
  const all = useMemo(() => actionFields(action, { row, session }), [action, row, session])
  return picked === undefined ? all : all.filter((field) => picked.includes(field.key))
}

function useInputDefaults(action: AnyAction, target: ActionTarget<unknown>, given: Values | undefined): Values {
  const { session } = useDataLayer()
  const row = targetRow(target)
  return useMemo(() => ({ ...actionDefaults(action, { row, session }), ...given }), [action, row, session, given])
}

function inputSchema(input: StandardSchema, fields: readonly ResolvedField<Values>[], row: unknown, locale: Locale) {
  return amountsSchema(withoutTransientSchema(input, fields), fields, { record: row, locale })
}

function submittedOf(submitted: unknown, form: { getValues: () => Values }): Values {
  return { ...form.getValues(), ...(isRecord(submitted) ? submitted : {}) }
}

function failure(outcome: ActionFormSubmit<unknown>) {
  if (outcome.outcome !== FormOutcome.failed) return undefined
  const fields: Record<string, FormErrorInput> = outcome.fields
  return new FormServerError(outcome.root ?? "", fields)
}

function PartialNotice({ form, retry }: { form: ActionFormState<unknown>; retry: () => unknown }) {
  const partial = form.partial
  if (!partial) return null
  return (
    <Alert tone="warning" live data-slot="action-form-partial">
      <AlertDescription className="flex flex-wrap items-center gap-items">
        {partial.message}
        {partial.retryLabel === undefined ? null : (
          <Button type="button" size="sm" variant="outline" loading={form.isPending} onClick={() => void retry()}>
            {partial.retryLabel}
          </Button>
        )}
      </AlertDescription>
    </Alert>
  )
}

type AgentProps = {
  action: AnyAction
  fields: readonly ResolvedField<Values>[]
  target: ActionTarget<unknown>
  form: ActionFormState<unknown>
  reason: string | undefined
  run: (values: Values) => Promise<ActionFormSubmit<unknown>>
  retry: () => Promise<ActionFormSubmit<unknown>>
}

function sentenceOf(outcome: ActionFormSubmit<unknown>) {
  if (outcome.outcome === FormOutcome.done) return outcome.message
  if (outcome.outcome === FormOutcome.partial) return outcome.partial.message
  return undefined
}

function ActionFormAgent({ action, fields, target, form, reason, run, retry }: AgentProps) {
  const instance = useFormInstance<Values>()
  const { labels } = useDataLayer()
  const { issues } = useLabels(action.options.resource)
  const settle = (outcome: ActionFormSubmit<unknown>) => {
    if (outcome.outcome !== FormOutcome.failed) return sentenceOf(outcome)
    for (const [name, message] of Object.entries(outcome.fields)) instance.setError(name, { type: "server", message })
    const why = [outcome.root, ...Object.values(outcome.fields)].filter((text) => text !== undefined).join(" ")
    throw new Error(`submit failed: ${why}`)
  }
  const handle: ActionFormHandle = {
    refusal: labels.refusal,
    gate: () => reason ?? (form.isPending ? labels.refusals.alreadyRunning : undefined),
    retryGate: () => (form.partial?.retryLabel === undefined ? labels.refusals.nothingToRetry : undefined),
    async submit(given) {
      const row = targetRow(target)
      const record = { ...(isRecord(row) ? row : {}), ...instance.getValues() }
      for (const [name, value] of Object.entries(storedValues(fields, given, record)))
        instance.setValue(name, value, { shouldDirty: true })
      if (!(await instance.trigger())) {
        const errors = fields.flatMap(({ key, label }) => {
          const { error } = instance.getFieldState(key)
          if (error === undefined) return []
          return [`${key}: ${errorText(error, key, label, issues)}`]
        })
        throw new Error(`submit failed: ${errors.join("; ")}`)
      }
      return settle(await run(instance.getValues()))
    },
    retry: async () => settle(await retry()),
  }
  return (
    <ActionFormRoot
      handle={handle}
      aria-label={action.labelFor(targetRow(target))}
      className="sr-only"
      {...(action.destructive
        ? { "data-agent-confirm": action.confirmFor(target)?.description ?? action.labelFor(targetRow(target)) }
        : {})}
    />
  )
}

/**
 * A form bound to any `defineAction` with an `input`: invite a member, reply, receive stock, cancel with a reason.
 * The schema checks it, the server's field errors land on their fields worded by code, a partial answer keeps it
 * open with a retry, and success shows the action's sentence and puts the defaults back.
 */
function ActionForm({
  action: actionProp,
  target = noTarget,
  defaults: given,
  fields: picked,
  children,
  labels: own,
  partial,
  values,
  onDone,
  label,
  resetOnDone = true,
  className,
}: ActionFormProps) {
  const { locale } = useDataLayer()
  const action = useLocalized(actionProp)
  const { issues } = useLabels(action.options.resource)
  const fields = useInputFields(action, picked, target)
  const defaults = useInputDefaults(action, target, given)
  const form = useActionForm(action, target, {
    label: (path) => fields.find((field) => field.key === path)?.label,
    ...(partial ? { partial } : {}),
    ...(values ? { values } : {}),
  })
  const [formKey, setFormKey] = useState(0)
  const input = action.options.input
  const reason = isRefusal(form.allowed) ? form.allowed.reason : undefined
  const confirm = action.confirmFor(target)
  const actionLabel = action.labelFor(targetRow(target))
  if (!isStandardSchema(input)) return null

  const finish = (outcome: ActionFormSubmit<unknown>) => {
    if (outcome.outcome === FormOutcome.done) {
      if (resetOnDone) setFormKey((key) => key + 1)
      onDone?.(outcome.result)
    }
    return outcome
  }
  const run = async (submitted: Values) => finish(await form.submit(submitted))
  const retry = async () => finish(await form.retry())

  return (
    <div data-slot="action-form" className={cn("flex flex-col gap-group", className)}>
      <Form
        key={formKey}
        messages={issues}
        schema={inputSchema(input, fields, targetRow(target), locale)}
        defaultValues={defaults}
        label={label ?? actionLabel}
        className="flex flex-col gap-group"
        onSubmit={async (submitted, helpers) => {
          const failed = failure(await run(submittedOf(submitted, helpers.form)))
          if (failed) throw failed
        }}
      >
        {children ?? <ResourceFields fields={fields} context={{ row: undefined, record: targetRow(target) }} />}
        <PartialNotice form={form} retry={retry} />
        <FormRootError />
        {reason === undefined ? null : (
          <p data-slot="action-form-refused" className="text-body-sm text-muted-foreground">
            {reason}
          </p>
        )}
        <FormActions
          {...(action.destructive
            ? { tone: "destructive", confirm: confirm?.description ?? actionLabel }
            : { tone: "default" })}
          labels={{ submit: own?.submit ?? confirm?.confirmLabel ?? actionLabel }}
          submitDisabled={reason !== undefined}
        />
        <ActionFormAgent
          action={action}
          fields={fields}
          target={target}
          form={form}
          reason={reason}
          run={run}
          retry={retry}
        />
      </Form>
      {form.message === undefined ? null : (
        <Alert tone="success" live data-slot="action-form-done">
          <AlertDescription>{form.message}</AlertDescription>
        </Alert>
      )}
    </div>
  )
}

/**
 * `ActionForm` in a `FormDialog`: it closes once the action is done and toasts its sentence, and stays open with the
 * errors on the fields, or with a partial answer's message and retry. Where the action isn't `visible` there is no
 * button, and where it's refused the button is off and says why.
 */
function ActionFormDialog({
  action: actionProp,
  target = noTarget,
  defaults: given,
  fields: picked,
  children,
  labels: own,
  partial,
  values,
  onDone,
  trigger,
  triggerVariant,
  open: openProp,
  onOpenChange,
  onSuccess,
  title,
  description,
}: ActionFormDialogProps) {
  const { labels, locale, session } = useDataLayer()
  const action = useLocalized(actionProp)
  const { issues } = useLabels(action.options.resource)
  const announce =
    onSuccess ??
    ((_result: unknown, message: string | undefined) => {
      if (message !== undefined) toast.success(message)
    })
  const fields = useInputFields(action, picked, target)
  const defaults = useInputDefaults(action, target, given)
  const form = useActionForm(action, target, {
    label: (path) => fields.find((field) => field.key === path)?.label,
    ...(partial ? { partial } : {}),
    ...(values ? { values } : {}),
  })
  const [ownOpen, setOwnOpen] = useState(false)
  const stayOpen = useRef(false)
  const open = openProp ?? ownOpen
  const input = action.options.input
  const reason = isRefusal(form.allowed) ? form.allowed.reason : undefined
  const confirm = action.confirmFor(target)
  const actionLabel = action.labelFor(targetRow(target))
  if (!isStandardSchema(input) || (!open && !action.visibleFor(target, { session }))) return null
  if (!open && reason !== undefined && trigger !== undefined)
    return (
      <Button variant={triggerVariant ?? "outline"} disabled focusableWhenDisabled tooltip={reason}>
        {trigger}
      </Button>
    )

  const setOpen = (next: boolean) => {
    if (!next) form.reset()
    setOwnOpen(next)
    onOpenChange?.(next)
  }

  const finish = (outcome: ActionFormSubmit<unknown>, closes: boolean) => {
    stayOpen.current = outcome.outcome === FormOutcome.partial
    if (outcome.outcome === FormOutcome.done) {
      announce(outcome.result, outcome.message)
      onDone?.(outcome.result)
      if (closes) setOpen(false)
    }
    return outcome
  }
  const submitFromForm = async (submitted: Values) => finish(await form.submit(submitted), false)
  const run = async (submitted: Values) => finish(await form.submit(submitted), true)
  const retry = async () => finish(await form.retry(), true)

  return (
    <FormDialog
      messages={issues}
      schema={inputSchema(input, fields, targetRow(target), locale)}
      defaultValues={defaults}
      title={title ?? confirm?.title ?? actionLabel}
      description={description ?? confirm?.description ?? action.description}
      trigger={trigger}
      triggerVariant={triggerVariant ?? "outline"}
      open={open}
      onOpenChange={(next, details) => {
        if (!next && details.reason === "submit" && stayOpen.current) return
        setOpen(next)
      }}
      labels={{
        submit: own?.submit ?? confirm?.confirmLabel ?? actionLabel,
        cancel: confirm?.cancelLabel ?? labels.cancel,
      }}
      {...(action.destructive ? { tone: "destructive", confirm: confirm?.description ?? actionLabel } : {})}
      onSubmit={async (submitted, helpers) => {
        const failed = failure(await submitFromForm(submittedOf(submitted, helpers.form)))
        if (failed) throw failed
      }}
    >
      {children ?? <ResourceFields fields={fields} context={{ row: undefined, record: targetRow(target) }} />}
      <PartialNotice form={form} retry={retry} />
      <ActionFormAgent
        action={action}
        fields={fields}
        target={target}
        form={form}
        reason={reason}
        run={run}
        retry={retry}
      />
    </FormDialog>
  )
}

export { ActionForm, ActionFormDialog }
export type { ActionFormDialogProps, ActionFormProps }
