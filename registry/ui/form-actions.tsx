"use client"

import { useId, type ReactNode } from "react"
import { useFormState } from "react-hook-form"
import { CircleExclamationPointIcon } from "lucide-react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { errorText, useFormContext, type ErrorLike } from "@/components/ui/form-context"
import { useFormFlag, useFormReason } from "@/components/ui/use-form-sync"
import { cn } from "@/lib/utils"
import { ActionTone, Tone } from "@/lib/tone"

type FormRootErrorProps = {
  title?: ReactNode
  className?: string
}

/** A thrown error, a server message or a schema issue with no field. Focused after a submit. */
function FormRootError({ title, className }: FormRootErrorProps) {
  const { form, messages, setRoot } = useFormContext("FormRootError")
  const { errors } = useFormState({ control: form.control, name: "root" })
  const root = errors.root
  const lines = [root?.server, root?.message === undefined ? undefined : root]
    .filter((error): error is ErrorLike => Boolean(error?.message || error?.type))
    .flatMap((error) => errorText(error, "root", undefined, messages).split("\n"))

  if (lines.length === 0) return null
  return (
    <Alert
      ref={setRoot}
      tone="destructive"
      live
      tabIndex={-1}
      data-slot="form-root-error"
      className={cn("focus:outline-none", className)}
    >
      <CircleExclamationPointIcon />
      {title === undefined ? null : <AlertTitle>{title}</AlertTitle>}
      <AlertDescription>
        {lines.length === 1 ? (
          lines[0]
        ) : (
          <ul className="flex list-disc flex-col gap-inline ps-group">
            {lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        )}
      </AlertDescription>
    </Alert>
  )
}

type FormActionsTone =
  | { tone?: typeof ActionTone.default; confirm?: string }
  | {
      tone: typeof Tone.destructive
      /** Sentence an agent must show a person before submitting, e.g. "Deletes the project and its files". */
      confirm: string
    }

type FormActionsLabels = {
  submit: ReactNode
  /** What screen readers hear once the submit has been pending for a second, in the page's language. */
  pending?: string
}

type FormActionsProps = FormActionsTone & {
  labels: FormActionsLabels
  /** The cancel button's text; shown when set. */
  cancel?: ReactNode
  onCancel?: () => void
  /** Another control, like a "Save draft" Button, placed before cancel. */
  secondaryAction?: ReactNode
  /** Disables submit and cancel while something outside the form is busy; the form doesn't submit. */
  disabled?: boolean
  /** Disables only submit, for example until a required upload finishes; the form doesn't submit. */
  submitDisabled?: boolean
  /**
   * Why submit is off, in the page's language: shown beside it while `submitDisabled`, and the reason an agent's
   * submit is refused with.
   */
  submitDisabledReason?: string
  /** Shows the pending look for work the app runs itself (the form's own submit needs nothing); the form doesn't submit. */
  pending?: boolean
  className?: string
}

function FormActions({
  labels,
  cancel,
  onCancel,
  secondaryAction,
  tone = "default",
  confirm,
  disabled = false,
  submitDisabled = false,
  submitDisabledReason,
  pending: forcedPending = false,
  className,
}: FormActionsProps) {
  const context = useFormContext("FormActions")
  const reasonId = useId()
  const destructive = tone === ActionTone.destructive
  const { setConfirm, setBlocked, setBlockedReason } = context
  useFormFlag(setConfirm, destructive)
  const blocked = disabled || submitDisabled || forcedPending
  useFormFlag(setBlocked, blocked)
  const reason = submitDisabled && submitDisabledReason !== "" ? submitDisabledReason : undefined
  useFormReason(setBlockedReason, reason)
  const pending = context.isPending || forcedPending

  return (
    <div
      data-slot="form-actions"
      className={cn(
        "flex flex-wrap items-center justify-end gap-items narrow:flex-col-reverse narrow:items-stretch",
        className,
      )}
    >
      {reason === undefined ? null : (
        <p id={reasonId} data-slot="form-actions-reason" className="text-caption text-muted-foreground">
          {reason}
        </p>
      )}
      {secondaryAction}
      {cancel === undefined ? null : (
        <Button type="button" variant="outline" disabled={pending || disabled} onClick={onCancel}>
          {cancel}
        </Button>
      )}
      <Button
        type="submit"
        variant={destructive ? "destructive" : "default"}
        loading={pending}
        disabled={(disabled || submitDisabled || context.waiting !== undefined) && !pending}
        pendingAnnouncement={labels.pending}
        aria-describedby={reason === undefined ? undefined : reasonId}
        data-agent-confirm={confirm}
      >
        {labels.submit}
      </Button>
    </div>
  )
}

export { FormActions, FormRootError }
export type { FormActionsLabels, FormActionsProps, FormRootErrorProps }
