"use client"

import type { StandardSchemaV1 } from "@standard-schema/spec"
import type { DialogOpenChangeReason } from "@ui-sdk/react/dialog"
import { useRef, useState, type ComponentProps, type ReactNode } from "react"
import type { FieldValues, UseFormReturn } from "react-hook-form"

import { Button, type buttonVariants } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { frameProps, type DialogFrameProps } from "@/components/ui/dialog-window"
import {
  Dialog,
  DialogBackdrop,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  type DialogSize,
} from "@/components/ui/dialog"
import {
  Form,
  FormActions,
  FormRootError,
  toFormErrors,
  type FormActionsLabels,
  type FormActionsProps,
  type FormLabels,
  type FormProps,
} from "@/components/ui/form"
import { assumeType, isRecord } from "@/lib/narrow"
import { cn } from "@/lib/utils"
import type { VariantProps } from "class-variance-authority"
import { ChangeReason } from "@/lib/change-reason"
import { Tone } from "@/lib/tone"

/** What `prepare` may return: other values for the review and `onSubmit`, or an error in any shape `onSubmit` throws. */
type ReviewPrepareResult<Values> = { values?: Values; error?: unknown }

type ReviewPrepareContext<Input extends FieldValues> = {
  /** The form's react-hook-form instance: `setValue` or `reset` here changes what the fields show after Edit. */
  form: UseFormReturn<Input>
}

type ReviewState<Values> = {
  values: Values
  /** What the last confirm threw, until the review opens again. */
  error: unknown
  isPending: boolean
}

export const FormDialogStep = { form: "form", review: "review" } as const
export type FormDialogStep = (typeof FormDialogStep)[keyof typeof FormDialogStep]

type ReviewStep<Values, Input extends FieldValues = FieldValues> = {
  /** What the person checks before confirming, from the parsed (or prepared) values, sensitive ones masked. */
  render: (values: Values) => ReactNode
  labels: {
    /** Goes back from the review to the fields. */
    edit: ReactNode
    /** Submits what was reviewed. */
    confirm: ReactNode
  }
  /**
   * Runs after validation, before the review, with the submit pending. Returned `{ values }` are reviewed, submitted
   * and written into the form for Edit; they win over fields set through `form`, whose values are otherwise parsed
   * again and reviewed. `{ error }` (or a throw) stays on the fields.
   */
  prepare?: (
    values: Values,
    context: ReviewPrepareContext<Input>,
  ) => Promise<ReviewPrepareResult<Values> | void> | ReviewPrepareResult<Values> | void
  /** `false` hides the edit button, for example once a delivery failed. `true` by default. */
  editable?: boolean | ((state: ReviewState<Values>) => boolean)
  /** The dialog's title while reviewing, or a function of the step for both. The dialog's `title` by default. */
  title?: ReactNode | ((step: FormDialogStep) => ReactNode)
  /**
   * What the review gets in place of a sensitive field's value, at the field's name; `••••••••` by default. The
   * value itself stays in its control and reaches `onSubmit` on confirm.
   */
  maskedValue?: string
}

const defaultMaskedValue = "••••••••"

/**
 * Why the dialog opened or closed: `submit` once `onSubmit` resolved, `cancel` from the Cancel button, `escape`,
 * `outside` (a press outside it), `dismiss` for any other dismissal (a back gesture, a swipe, a parent closing),
 * `trigger` when its trigger opened it, and `imperative` when the `open` prop changed it.
 */
export const FormDialogOpenChangeReason = {
  submit: "submit",
  cancel: "cancel",
  dismiss: "dismiss",
  escape: "escape",
  outside: "outside",
  trigger: "trigger",
} as const
export type FormDialogOpenChangeReason =
  | (typeof FormDialogOpenChangeReason)[keyof typeof FormDialogOpenChangeReason]
  | typeof ChangeReason.imperative

type FormDialogOpenChangeDetails = {
  reason: FormDialogOpenChangeReason
  /** UI SDK's own reason, when the Dialog reported the change. */
  dialogReason?: DialogOpenChangeReason
}

function throwAsIs(error: unknown): never {
  throw error
}

function withValueAt<Values>(values: Values, path: readonly string[], value: unknown): Values {
  const [key, ...rest] = path
  if (key === undefined || !isRecord(values) || !(key in values)) return values
  const copy = Array.isArray(values) ? Object.assign([], values) : { ...values }
  Reflect.set(copy, key, rest.length === 0 ? value : withValueAt(values[key], rest, value))
  return copy
}

function valueAt(values: unknown, path: readonly string[]): unknown {
  let current = values
  for (const key of path) current = isRecord(current) ? current[key] : undefined
  return current
}

function maskSecrets<Values>(values: Values, names: readonly string[], masked: string) {
  return names.reduce((result, name) => withValueAt(result, name.split("."), masked), values)
}

function withSecrets<Values>(reviewed: Values, submitted: unknown, names: readonly string[]) {
  return names.reduce((result, name) => {
    const path = name.split(".")
    return withValueAt(result, path, valueAt(submitted, path))
  }, reviewed)
}

function toReason(open: boolean, reason: DialogOpenChangeReason): FormDialogOpenChangeReason {
  if (open) return reason === ChangeReason.imperative ? "imperative" : "trigger"
  if (reason === ChangeReason.escapeKey) return "escape"
  if (reason === ChangeReason.outsidePress) return "outside"
  if (reason === ChangeReason.closePress) return "cancel"
  return "dismiss"
}

type FormDialogLabels = FormLabels &
  FormActionsLabels & {
    cancel: ReactNode
    /** With `confirmDiscard`: closes and loses the changes. "Discard" by default. */
    discard?: ReactNode
    /** With `confirmDiscard`: goes back to the form. "Keep editing" by default. */
    keepEditing?: ReactNode
  }

type FormDialogProps<Schema extends StandardSchemaV1> = Omit<
  FormProps<Schema>,
  "onPendingChange" | "onDirtyChange" | "className" | "children" | "labels"
> &
  Pick<FormActionsProps, "tone" | "confirm" | "secondaryAction" | "submitDisabled" | "submitDisabledReason"> &
  DialogFrameProps & {
    open?: boolean
    defaultOpen?: boolean
    /** `details.reason` says why: `submit`, `cancel`, `escape`, `outside`, `dismiss`, or `trigger` when it opens. */
    onOpenChange?: (open: boolean, details: FormDialogOpenChangeDetails) => void
    /** Runs once opening or closing has finished, after the transition, with the same details. */
    onOpenChangeComplete?: (open: boolean, details: FormDialogOpenChangeDetails) => void
    /** Content of the button that opens the dialog. Omit it when opening through `open`. */
    trigger?: ReactNode
    triggerVariant?: VariantProps<typeof buttonVariants>["variant"]
    title: ReactNode
    description?: ReactNode
    size?: DialogSize
    labels: FormDialogLabels
    /** Where focus goes once the dialog closes; the trigger by default. */
    returnFocus?: ComponentProps<typeof DialogContent>["finalFocus"]
    /** With unsaved changes, closing asks this question first. */
    confirmDiscard?: string
    /** Submit validates and shows a review; confirming it runs `onSubmit`. */
    reviewStep?: ReviewStep<StandardSchemaV1.InferOutput<Schema>, StandardSchemaV1.InferInput<Schema> & FieldValues>
    rootErrorTitle?: ReactNode
    /** Keeps the dialog and what it holds out of agents' view, for something they may not do. */
    agentHidden?: boolean
    className?: string
    children?: ReactNode
  }

function FormDialog<Schema extends StandardSchemaV1>({
  open: openProp,
  defaultOpen = false,
  onOpenChange,
  onOpenChangeComplete,
  trigger,
  triggerVariant,
  title,
  description,
  size = "md",
  labels,
  secondaryAction,
  returnFocus,
  confirmDiscard,
  reviewStep,
  rootErrorTitle,
  agentHidden = false,
  tone,
  confirm,
  submitDisabled,
  submitDisabledReason,
  onSubmit,
  className,
  children,
  closeButton,
  maximizable,
  maximized,
  defaultMaximized,
  onMaximizedChange,
  dialogLabels,
  ...form
}: FormDialogProps<Schema>) {
  type Output = StandardSchemaV1.InferOutput<Schema>
  type Input = StandardSchemaV1.InferInput<Schema> & FieldValues
  const [ownOpen, setOwnOpen] = useState(defaultOpen)
  const [pending, setPending] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [asking, setAsking] = useState(false)
  const [review, setReview] = useState<{ values: Output; error: unknown } | null>(null)
  const open = openProp ?? ownOpen
  const guarded = Boolean(confirmDiscard) && dirty
  const lastChange = useRef<{ open: boolean; details: FormDialogOpenChangeDetails }>({
    open,
    details: { reason: "imperative" },
  })
  const askedBy = useRef<FormDialogOpenChangeDetails>({ reason: "cancel" })
  const clearKeptSecrets = useRef<(() => void) | null>(null)

  const setOpen = (next: boolean, details: FormDialogOpenChangeDetails) => {
    if (!next) {
      clearKeptSecrets.current?.()
      clearKeptSecrets.current = null
      setReview(null)
      setAsking(false)
    }
    lastChange.current = { open: next, details }
    if (openProp === undefined) setOwnOpen(next)
    onOpenChange?.(next, details)
  }

  const ask = (details: FormDialogOpenChangeDetails) => {
    askedBy.current = details
    setAsking(true)
  }

  const requestClose = (details: FormDialogOpenChangeDetails) => {
    if (pending) return
    if (guarded) ask(details)
    else setOpen(false, details)
  }

  const startReview = async (values: Output, instance: UseFormReturn<Input>) => {
    if (!reviewStep?.prepare) return values
    let writes = 0
    const stop = instance.subscribe({
      formState: { values: true },
      callback: () => {
        writes += 1
      },
    })
    // Workaround: React Compiler 1.0 can't compile try/finally.
    const prepared: ReviewPrepareResult<Output> | void = await Promise.resolve(
      reviewStep.prepare(values, { form: instance }),
    ).finally(stop)
    if (prepared && prepared.error !== undefined) throwAsIs(prepared.error)
    if (prepared?.values !== undefined) {
      // Workaround: react-hook-form types setValue by the form's paths, which TypeScript can't relate to the schema output's keys.
      const setValueByFieldName = assumeType<(name: string, value: unknown, options: { shouldDirty: boolean }) => void>(
        instance.setValue,
      )
      if (isRecord(prepared.values))
        for (const [name, value] of Object.entries(prepared.values))
          setValueByFieldName(name, value, { shouldDirty: true })
      return prepared.values
    }
    if (writes === 0) return values
    const result = await form.schema["~standard"].validate(instance.getValues())
    if (result.issues)
      throw Object.assign(new Error("The values don't match the form's schema."), { issues: result.issues })
    // Workaround: a generic Schema's validate is typed by its constraint, StandardSchemaV1<unknown>, not by its output.
    return assumeType<Output>(result.value)
  }

  const showSubmitError = (error: unknown) => {
    if (Object.keys(toFormErrors(error)?.fieldErrors ?? {}).length > 0) setReview(null)
    else setReview((current) => current && { ...current, error })
  }

  const submit: FormProps<Schema>["onSubmit"] = async (values, helpers) => {
    if (reviewStep && !review) {
      const reviewed = await startReview(values, helpers.form)
      clearKeptSecrets.current = helpers.keepSecrets()
      setReview({
        values: maskSecrets(reviewed, helpers.sensitiveFields, reviewStep.maskedValue ?? defaultMaskedValue),
        error: undefined,
      })
      return
    }
    const submitted = review ? withSecrets(review.values, values, helpers.sensitiveFields) : values
    // Workaround: React Compiler 1.0 can't compile a conditional inside try.
    try {
      await onSubmit(submitted, helpers)
    } catch (error) {
      showSubmitError(error)
      throw error
    }
    setOpen(false, { reason: "submit" })
  }

  const reviewing = Boolean(review && reviewStep)
  const editable =
    review && typeof reviewStep?.editable === "function"
      ? reviewStep.editable({ values: review.values, error: review.error, isPending: pending })
      : reviewStep?.editable !== false
  const stepTitle = reviewStep?.title
  const shownTitle =
    typeof stepTitle === "function"
      ? stepTitle(reviewing ? "review" : "form")
      : reviewing && stepTitle !== undefined
        ? stepTitle
        : title

  const actions = (
    <FormActions
      {...(tone === Tone.destructive ? { tone, confirm: confirm! } : { confirm })}
      labels={{ submit: reviewing ? reviewStep!.labels.confirm : labels.submit, pending: labels.pending }}
      submitDisabled={submitDisabled}
      submitDisabledReason={submitDisabledReason}
      cancel={labels.cancel}
      onCancel={() => {
        requestClose({ reason: "cancel" })
      }}
      secondaryAction={
        reviewing ? (
          editable ? (
            <Button
              type="button"
              variant="ghost"
              disabled={pending}
              onClick={() => {
                setReview(null)
              }}
            >
              {reviewStep!.labels.edit}
            </Button>
          ) : null
        ) : (
          secondaryAction
        )
      }
      className="shrink-0"
    />
  )

  return (
    <Dialog
      open={open}
      onOpenChange={(next, details) => {
        if (!next && pending) details.cancel()
        else if (!next && guarded && details.reason === ChangeReason.closePress) {
          details.cancel()
          ask({ reason: "cancel", dialogReason: details.reason })
        } else setOpen(next, { reason: toReason(next, details.reason), dialogReason: details.reason })
      }}
      onOpenChangeComplete={(next) => {
        // Spec: an opening that finishes after a quick close mustn't take the close's reason.
        const change = lastChange.current
        if (change.open !== next) return onOpenChangeComplete?.(next, { reason: "imperative" })
        lastChange.current = { open: next, details: { reason: "imperative" } }
        onOpenChangeComplete?.(next, change.details)
      }}
      dismissible={!pending && !guarded}
      onDismissAttempt={(attempt) => {
        if (!pending && guarded) ask({ reason: toReason(false, attempt.reason), dialogReason: attempt.reason })
      }}
    >
      {trigger === undefined ? null : <DialogTrigger variant={triggerVariant}>{trigger}</DialogTrigger>}
      <DialogBackdrop />
      <DialogContent
        {...frameProps({ closeButton, maximizable, maximized, defaultMaximized, onMaximizedChange, dialogLabels })}
        size={size}
        finalFocus={returnFocus}
        aria-busy={pending || undefined}
        className={cn("overflow-hidden", className)}
        {...(agentHidden ? { "data-agent-hidden": "" } : {})}
      >
        <DialogHeader>
          <DialogTitle>{shownTitle}</DialogTitle>
          {description === undefined ? null : <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <Form
          {...form}
          labels={labels}
          onSubmit={submit}
          onPendingChange={setPending}
          onDirtyChange={setDirty}
          className="min-h-0 flex-1"
        >
          <DialogBody>
            {reviewStep ? (
              <div
                data-slot="form-dialog-fields"
                hidden={reviewing}
                inert={reviewing}
                data-agent-hidden={reviewing ? "" : undefined}
                className={reviewing ? undefined : "contents"}
              >
                {children}
              </div>
            ) : (
              children
            )}
            {review && reviewStep ? (
              <div data-slot="form-dialog-review" className="flex flex-col gap-group">
                {reviewStep.render(review.values)}
              </div>
            ) : null}
            <FormRootError title={rootErrorTitle} />
          </DialogBody>
          {actions}
        </Form>
        {confirmDiscard === undefined ? null : (
          <ConfirmDialog
            open={asking}
            onOpenChange={setAsking}
            title={confirmDiscard}
            labels={{ confirm: labels.discard ?? "Discard", cancel: labels.keepEditing ?? "Keep editing" }}
            onConfirm={() => {
              setOpen(false, askedBy.current)
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

export { FormDialog }
export type {
  FormDialogLabels,
  FormDialogOpenChangeDetails,
  FormDialogProps,
  ReviewPrepareContext,
  ReviewPrepareResult,
  ReviewState,
  ReviewStep,
}
