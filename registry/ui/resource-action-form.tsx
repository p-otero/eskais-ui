"use client"

import {
  actionDefaults,
  actionFields,
  actionFormSchema,
  actionTargetOf,
  doneOf,
  errorEventOf,
} from "@eskais/app-sdk/blocks"
import { AgentPolicy, dataLabelsOf } from "@eskais/app-sdk"
import {
  DecisionKind,
  type ActionOn,
  type ActionTarget,
  type Action,
  type AnyAction,
  type AppError,
  type FieldTextOptions,
  type ResolvedField,
} from "@eskais/app-sdk"
import {
  type ActionDone,
  type ActionErrorEvent,
  type ActionFormResult,
  useActionForm,
  type UseActionFormOptions,
  useDataLayer,
  useLabels,
  useLocalized,
} from "@eskais/app-sdk/react"
import { useMemo, useRef, useState, type ReactNode } from "react"

import { ActionFormAgent, waits } from "@/components/ui/resource-action-form-agent"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { PartialNotice } from "@/components/ui/resource-action-form-partial"
import { Button, type ButtonLookProps } from "@/components/ui/button"
import { withKindControls } from "@/components/ui/field-kind-controls"
import { Form, FormActions, FormRootError, FormServerError, type FormErrorInput } from "@/components/ui/form"
import type { DialogLabels } from "@/components/ui/dialog-window"
import { FormDialog } from "@/components/ui/form-dialog"
import { ResourceFields } from "@/components/ui/resource-fields"
import { confirmText } from "@/components/ui/resource-action-confirm"
import { hiddenFromAgents, targetRow } from "@/components/ui/resource-kit"
import { toast } from "@/components/ui/toast"
import { ChangeReason } from "@/lib/change-reason"
import { cn } from "@/lib/utils"

type Values = Record<string, unknown>

// Spec: a field may start empty (`null`) before the person picks, and a transient field has no key in the input.
type ActionFormDefaults<I> = I extends object ? { [Key in keyof I]?: I[Key] | null } & Values : Values

type ActionFormBaseProps<T, I, R, E extends string | number> = {
  action: Action<T, I, R, E>
  /** The row or rows it runs on, or `view.selection.on(rows)`; none (a global action) by default. */
  on?: ActionOn<T>
  /** The values it opens with, and goes back to after a submit that's done, over the action's own `defaults`. */
  defaults?: ActionFormDefaults<I>
  /** The fields to show, by key: all of the input schema's by default. */
  fields?: readonly string[]
  /** Fields of its own instead of the input schema's, as `FormField`s. */
  children?: ReactNode
  labels?: { /** The action's `confirm.confirmLabel`, else its label, by default. */ submit?: string }
  /** An answer that isn't done keeps the form open with its message and, with `retry`, a button to go on. */
  partial?: UseActionFormOptions<R>["partial"]
  /** Values for a code's message the server doesn't send: a setting's maximum. */
  values?: FieldTextOptions["values"]
  /** After a submit that's done, with `{ action, id, result, is }`, as every `onSuccess`. */
  onSuccess?: (done: ActionDone<Action<T, I, R, E>>) => void
  /** After a submit that failed, with `{ action, id, error }`; a call the backend holds (its 202) isn't one. */
  onError?: (failed: ActionErrorEvent<Action<T, I, R, E>>) => void
}

type ActionFormProps<T = unknown, I = Values, R = unknown, E extends string | number = never> = ActionFormBaseProps<
  T,
  I,
  R,
  E
> & {
  /** The form's accessible name; the action's label by default. */
  label?: string
  /** Puts the defaults back after a submit that's done; `true` by default. */
  resetOnDone?: boolean
  className?: string
}

type ActionFormDialogProps<
  T = unknown,
  I = Values,
  R = unknown,
  E extends string | number = never,
> = ActionFormBaseProps<T, I, R, E> & {
  /** Content of the button that opens it; leave it out to open it through `open`. */
  trigger?: ReactNode
  triggerVariant?: ButtonLookProps["variant"]
  open?: boolean
  onOpenChange?: (open: boolean) => void
  /** Shows the success sentence instead of a toast: the action's `success`, else the app's. */
  announce?: (result: R, message: string | undefined) => void
  title?: string
  description?: string
  /** The dialog's own buttons; `close` is the catalog's by default. */
  dialogLabels?: Partial<DialogLabels>
}

function errorTo<T, I, R, E extends string | number>(
  action: Action<T, I, R, E>,
  onError: (failed: ActionErrorEvent<Action<T, I, R, E>>) => void,
) {
  return (failed: { error: AppError }) => {
    onError(errorEventOf<Action<T, I, R, E>>(action, failed.error))
  }
}

function useInputFields(
  action: AnyAction,
  picked: readonly string[] | undefined,
  target: ActionTarget<unknown>,
): ResolvedField<Values>[] {
  const { session } = useDataLayer()
  const row = targetRow(target)
  const all = useMemo(() => withKindControls(actionFields(action, { row, session })), [action, row, session])
  return picked === undefined ? all : all.filter((field) => picked.includes(field.key))
}

function useInputDefaults(action: AnyAction, target: ActionTarget<unknown>, given: Values | undefined): Values {
  const { session } = useDataLayer()
  const row = targetRow(target)
  return useMemo(() => ({ ...actionDefaults(action, { row, session }), ...given }), [action, row, session, given])
}

// Spec: the values as the form holds them, not the schema's output: the run parses them, once, so a `transform` in
// the input sees what the person chose.
const submittedOf = (form: { getValues: () => Values }): Values => form.getValues()

function failure(outcome: ActionFormResult<unknown, string | number>) {
  if (outcome.ok || outcome.partial !== undefined || waits(outcome)) return undefined
  const fields: Record<string, FormErrorInput> = outcome.fields
  return new FormServerError(outcome.root ?? "", fields)
}

/**
 * A form bound to any `defineAction` with an `input`: invite a member, reply, receive stock, cancel with a reason.
 * The schema checks it, the server's field errors land on their fields worded by code, a partial answer keeps it
 * open with a retry, and success shows the action's sentence and puts the defaults back. Where `can` answers
 * `Hidden` it shows the fields read-only, with no button, and offers agents nothing.
 */
function ActionForm<T, I, R, E extends string | number = never>({
  action: actionProp,
  on,
  defaults: given,
  fields: picked,
  children,
  labels: own,
  partial,
  values,
  onSuccess,
  onError,
  label,
  resetOnDone = true,
  className,
}: ActionFormProps<T, I, R, E>) {
  const { locale, session } = useDataLayer()
  const action = useLocalized(actionProp)
  const { issues } = useLabels(dataLabelsOf, action.options.resource)
  const target = useMemo(() => actionTargetOf(on), [on])
  const fields = useInputFields(action, picked, target)
  const defaults = useInputDefaults(action, target, given)
  const form = useActionForm(action, {
    on,
    label: (path) => fields.find((field) => field.key === path)?.label,
    ...(partial ? { partial } : {}),
    ...(values ? { values } : {}),
    ...(onError ? { onError: errorTo(action, onError) } : {}),
  })
  const [formKey, setFormKey] = useState(0)
  const row = targetRow(target)
  const schema = actionFormSchema(action, fields, { row, session, locale })
  const reason = form.decision.kind !== DecisionKind.allowed ? form.decision.reason : undefined
  const confirm = action.confirmFor(target)
  const actionLabel = action.labelFor(targetRow(target))
  const shown = action.visibleFor(target, { session })
  if (schema === undefined) return null

  const finish = (outcome: ActionFormResult<R, E>) => {
    if (waits(outcome)) {
      if (resetOnDone) setFormKey((key) => key + 1)
      toast.warning(outcome.message)
    }
    if (outcome.ok && outcome.partial === undefined) {
      if (resetOnDone) setFormKey((key) => key + 1)
      onSuccess?.(doneOf<Action<T, I, R, E>>(action, outcome.value))
    }
    return outcome
  }
  const run = async (submitted: Values) => finish(await form.submit(submitted))
  const retry = async () => finish(await form.retry())

  return (
    <div
      data-slot="action-form"
      {...(shown ? hiddenFromAgents(action) : { "data-agent-hidden": "" })}
      className={cn("flex flex-col gap-group", className)}
    >
      <Form
        key={formKey}
        messages={issues}
        schema={schema}
        defaultValues={defaults}
        label={label ?? actionLabel}
        className="flex flex-col gap-group"
        onSubmit={async (_submitted, helpers) => {
          const failed = failure(await run(submittedOf(helpers.form)))
          if (failed) throw failed
        }}
      >
        {children ?? (
          <ResourceFields fields={fields} context={{ row: undefined, record: row, schema, disabled: !shown }} />
        )}
        {shown ? (
          <>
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
          </>
        ) : null}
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
 * errors on the fields, or with a partial answer's message and retry. A call the backend holds for a person (its 202)
 * closes it too, with the backend's reason as a warning. Where the action isn't `visible` there is no
 * button, and where it's refused the button is off and says why.
 */
function ActionFormDialog<T, I, R, E extends string | number = never>({
  action: actionProp,
  on,
  defaults: given,
  fields: picked,
  children,
  labels: own,
  partial,
  values,
  onSuccess,
  onError,
  trigger,
  triggerVariant,
  open: openProp,
  onOpenChange,
  announce: announceProp,
  title,
  description,
  dialogLabels,
}: ActionFormDialogProps<T, I, R, E>) {
  const { locale, session } = useDataLayer()
  const labels = useLabels(dataLabelsOf)
  const action = useLocalized(actionProp)
  const { issues } = useLabels(dataLabelsOf, action.options.resource)
  const announce =
    announceProp ??
    ((_result: R, message: string | undefined) => {
      if (message !== undefined) toast.success(message)
    })
  const target = useMemo(() => actionTargetOf(on), [on])
  const fields = useInputFields(action, picked, target)
  const defaults = useInputDefaults(action, target, given)
  const form = useActionForm(action, {
    on,
    label: (path) => fields.find((field) => field.key === path)?.label,
    ...(partial ? { partial } : {}),
    ...(values ? { values } : {}),
    ...(onError ? { onError: errorTo(action, onError) } : {}),
  })
  const [ownOpen, setOwnOpen] = useState(false)
  const stayOpen = useRef(false)
  const open = openProp ?? ownOpen
  const row = targetRow(target)
  const schema = actionFormSchema(action, fields, { row, session, locale })
  const reason = form.decision.kind !== DecisionKind.allowed ? form.decision.reason : undefined
  const confirm = action.confirmFor(target)
  const actionLabel = action.labelFor(targetRow(target))
  if (schema === undefined || (!open && !action.visibleFor(target, { session }))) return null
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

  const finish = (outcome: ActionFormResult<R, E>, closes: boolean) => {
    stayOpen.current = outcome.partial !== undefined
    if (waits(outcome)) {
      toast.warning(outcome.message)
      if (closes) setOpen(false)
    }
    if (outcome.ok && outcome.partial === undefined) {
      announce(outcome.value, outcome.message)
      onSuccess?.(doneOf<Action<T, I, R, E>>(action, outcome.value))
      if (closes) setOpen(false)
    }
    return outcome
  }
  const run = async (submitted: Values) => finish(await form.submit(submitted), true)
  const retry = async () => finish(await form.retry(), true)

  return (
    <FormDialog
      messages={issues}
      schema={schema}
      defaultValues={defaults}
      title={title ?? confirm?.title ?? actionLabel}
      description={description ?? confirm?.description ?? action.description}
      trigger={trigger}
      triggerVariant={triggerVariant ?? "outline"}
      open={open}
      onOpenChange={(next, details) => {
        if (!next && details.reason === ChangeReason.submit && stayOpen.current) return
        setOpen(next)
      }}
      labels={{
        submit: own?.submit ?? confirm?.confirmLabel ?? actionLabel,
        cancel: confirm?.cancelLabel ?? labels.cancel,
      }}
      dialogLabels={{ close: labels.close, ...dialogLabels }}
      agentHidden={action.agent === AgentPolicy.never}
      {...(action.destructive ? { tone: "destructive", confirm: confirmText(action, target) } : {})}
      onSubmit={async (_submitted, helpers) => {
        const failed = failure(finish(await form.submit(submittedOf(helpers.form)), false))
        if (failed) throw failed
      }}
    >
      {children ?? <ResourceFields fields={fields} context={{ row: undefined, record: row, schema }} />}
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
export type { ActionFormDefaults, ActionFormDialogProps, ActionFormProps }
