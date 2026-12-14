"use client"

import {
  ActionTargetKind,
  appShortcuts,
  failedTarget,
  Feedback,
  isBulkResult,
  isRefusal,
  isStandardSchema,
  Operation,
  refusalReason,
  ServiceFailure,
  unavailableError,
  type ActionTarget,
  type AnyAction,
  type AppError,
  type BulkResult,
} from "@eskais/app-sdk"
import {
  invalidateAfter,
  runAction,
  useAction,
  useDataLayer,
  useLocalized,
  type DataLayerValue,
} from "@eskais/app-sdk/react"
import { useQueryClient, type QueryClient } from "@tanstack/react-query"
import { lazy, Suspense, useState, type ReactNode } from "react"

import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { ResourceActionAgent } from "@/components/ui/resource-action-agent"
import { LoadingState } from "@/components/ui/loading-state"
import { LazyActionFormDialog } from "@/components/ui/resource-action-form-lazy"
import { targetRow } from "@/components/ui/resource-kit"
import { ShortcutHint } from "@/components/ui/shortcuts"
import { useAppShortcut, useShortcutOwner } from "@/components/ui/use-app-shortcut"
import { toast } from "@/components/ui/toast"

type ActionDialogProps = {
  action: AnyAction
  /** The row or rows it runs on; none (a global action) by default. */
  target?: ActionTarget<unknown>
  /** The trigger's content; the action's label for the target by default. */
  children?: ReactNode
  /** For an action with `input`: the input fields its form shows, by key. All of them by default. */
  fields?: readonly string[]
  /** For an action with `input`: fields of its own instead of the input's, as `FormField`s. */
  form?: ReactNode
  /** For an action with `input`: what its form opens with, over the action's own `defaults`. */
  defaults?: Readonly<Record<string, unknown>>
  /** The dialog's title; the confirmation's, else the action's label, by default. */
  title?: string
  description?: string
  labels?: {
    /** The button that does it, in the dialog: the confirmation's, else the action's label, by default. */
    submit?: string
  }
  variant?: "default" | "secondary" | "outline" | "ghost" | "destructive"
  size?: "default" | "sm"
  open?: boolean
  onOpenChange?: (open: boolean) => void
  onDone?: (result: unknown) => void
  hideTrigger?: boolean
}

// Perf: the preview loads when a confirm step that shows one opens, so an action's button doesn't carry history's words.
const ActionPreviewPanel = lazy(() =>
  import("@/components/ui/resource-action-preview").then((module) => ({ default: module.ActionPreviewPanel })),
)

type Layer = Pick<DataLayerValue, "labels" | "session" | "locale" | "errors" | "approvals" | "audit">

type Toasting = {
  action: AnyAction
  target: ActionTarget<unknown>
  run: (input?: unknown, options?: { target?: ActionTarget<unknown>; idempotencyKey?: string }) => Promise<unknown>
  layer: Layer
  client: QueryClient
  /** The run started in a dialog, which shows its error: no toast for it. */
  inDialog?: boolean
  /** Shows an error whose feedback is a dialog; a toast without it. */
  showDialog?: (error: AppError) => void
  /** Called after a retry of a bulk action's failed rows, started from its toast. */
  onDone?: (result: unknown) => void
}

function errorTextOf(layer: Layer, error: AppError) {
  return layer.errors.text(error, layer.locale, layer.labels.errors)
}

function wordedFailure(layer: Layer, raw: unknown) {
  const error = layer.errors.classify(raw)
  return new ServiceFailure({ ...error, message: errorTextOf(layer, error) })
}

function reportFailure(toasting: Toasting, raw: unknown) {
  const { action, layer } = toasting
  const error = layer.errors.classify(raw)
  const feedback = layer.errors.feedback(error, {
    operation: Operation.mutation,
    feedback: action.options.feedback?.error,
  })
  if (feedback === Feedback.silent || toasting.inDialog === true) return
  if (feedback === Feedback.dialog && toasting.showDialog) {
    toasting.showDialog(error)
    return
  }
  const reverted = action.options.optimistic !== undefined && action.options.resource !== undefined
  const description = errorTextOf(layer, error)
  toast.error(action.failureText(error) ?? layer.labels.failed, {
    description: reverted ? `${description} ${layer.labels.reverted}` : description,
  })
}

function reportBulk(toasting: Toasting, result: BulkResult<unknown>, input: unknown) {
  const { action, layer } = toasting
  const resource = action.options.resource
  const reasons = result.failed.slice(0, 3).map((entry) => {
    const title = resource ? resource.title(entry.row) : undefined
    const text = errorTextOf(layer, entry.error)
    return title === undefined ? text : `${title}: ${text}`
  })
  const key = result.idempotencyKey
  const retry = () =>
    void runWithToast(toasting, input, {
      target: failedTarget(result),
      ...(key === undefined ? {} : { idempotencyKey: key }),
    }).then(toasting.onDone, () => undefined)
  toast.warning(layer.labels.bulkResult(result.succeeded.length, result.failed.length, layer.locale.code), {
    description: reasons.join("\n"),
    action: { label: layer.labels.retryFailed(result.failed.length, layer.locale.code), onAction: retry },
  })
}

function undoOf({ action, target, layer, client }: Toasting, result: unknown) {
  const undo = action.options.undo
  if (!undo) return {}
  const revert = async () => {
    await undo(target, result, { signal: new AbortController().signal, session: layer.session })
    await invalidateAfter(client, action)
  }
  return { action: { label: layer.labels.undo, onAction: () => void revert() } }
}

async function runWithToast(
  toasting: Toasting,
  input: unknown,
  options: { target?: ActionTarget<unknown>; idempotencyKey?: string } = {},
) {
  const target = options.target ?? toasting.target
  let result: unknown
  try {
    result = await toasting.run(input, options)
  } catch (error) {
    reportFailure(toasting, error)
    throw error
  }
  const only = isBulkResult(result) && result.succeeded.length === 0 ? result.failed : []
  if (only.length === 1) {
    const failure = new ServiceFailure(only[0]!.error)
    reportFailure(toasting, failure)
    throw failure
  }
  if (isBulkResult(result) && result.failed.length > 0) {
    reportBulk(toasting, result, input)
    return result
  }
  announceSuccess({ ...toasting, target }, result)
  return result
}

function announceSuccess(toasting: Toasting, result: unknown) {
  const { action, layer, target } = toasting
  const count = isBulkResult(result) ? result.succeeded.length : (action.countOf(target) ?? 0)
  const text = action.successText(result, count)
  if (text !== undefined && layer.errors.successFeedback(action.options.feedback?.success) === Feedback.toast)
    toast.success(text, undoOf(toasting, result))
}

function runsAtOnce(action: AnyAction) {
  return action.confirm === undefined && action.options.input === undefined
}

async function runActionNow(
  client: QueryClient,
  given: AnyAction,
  target: ActionTarget<unknown>,
  layer: Layer,
  onDone?: (result: unknown) => void,
) {
  const action = given.in(layer.locale)
  const run = async (_input?: unknown, options: { target?: ActionTarget<unknown>; idempotencyKey?: string } = {}) => {
    const chosen = options.target ?? target
    const allowed = action.check(chosen, { session: layer.session, notAllowed: layer.labels.notAllowed })
    if (isRefusal(allowed)) throw unavailableError(action.id, allowed.reason, layer.labels.refusal)
    const { session, errors, approvals, audit } = layer
    return runAction<unknown, unknown, unknown>(client, action, chosen, undefined, {
      ...options,
      session,
      errors,
      approvals,
      audit,
    })
  }
  const result = await runWithToast({ action, target, run, layer, client, ...(onDone ? { onDone } : {}) }, undefined)
  onDone?.(result)
  return result
}

function useRunAction(
  given: AnyAction,
  target: ActionTarget<unknown>,
  showDialog?: (error: AppError) => void,
  onDone?: (result: unknown) => void,
) {
  const layer = useDataLayer()
  const client = useQueryClient()
  const action = useLocalized(given)
  const state = useAction(action, target)
  const toasting = (inDialog: boolean): Toasting => ({
    action,
    target,
    run: (input, options) => state.run(input, options),
    layer,
    client,
    inDialog,
    ...(showDialog ? { showDialog } : {}),
    ...(onDone ? { onDone } : {}),
  })
  const run = (input?: unknown) => runWithToast(toasting(false), input)
  const announce = (result: unknown) => {
    announceSuccess(toasting(true), result)
  }
  const runInDialog = async (input?: unknown) => {
    try {
      return await runWithToast(toasting(true), input)
    } catch (error) {
      throw wordedFailure(layer, error)
    }
  }
  return { ...state, run, runInDialog, announce }
}

const noTarget: ActionTarget<unknown> = { kind: ActionTargetKind.none }

/**
 * Any `defineAction` as a button: behind a `ConfirmDialog` when it confirms and a `FormDialog` when it takes input,
 * with a toast and Undo when it's done, and an `optimistic` change put back when it fails. When the action isn't
 * allowed, the button is off and says why in its tooltip.
 */
function ResourceActionButton({
  action: actionProp,
  target = noTarget,
  children,
  variant,
  size = "sm",
  open,
  onOpenChange,
  onDone,
  hideTrigger = false,
  fields,
  form,
  defaults,
  title,
  description,
  labels: own,
}: ActionDialogProps) {
  const layer = useDataLayer()
  const { labels, session } = layer
  const action = useLocalized(actionProp)
  const [failure, setFailure] = useState<AppError | undefined>()
  const state = useRunAction(action, target, setFailure, onDone)
  const reason = refusalReason(state.allowed)
  const finish = (result: unknown) => onDone?.(result)
  const visible = action.visibleFor(target, { session })
  const label = action.labelFor(targetRow(target))
  const content = children ?? label
  const input = action.options.input
  const confirm = action.confirmFor(target)
  const shortcut = action.options.shortcut
  const opens = input !== undefined || confirm !== undefined
  const [ownOpen, setOwnOpen] = useState(false)
  const dialogOpen = open ?? (shortcut === undefined ? undefined : ownOpen)
  const setDialogOpen = (next: boolean) => {
    setOwnOpen(next)
    onOpenChange?.(next)
  }
  const keyed = shortcut !== undefined && !hideTrigger && reason === undefined && visible
  useAppShortcut(
    shortcut,
    () => {
      setDialogOpen(true)
    },
    {
      id: action.id,
      tracker: appShortcuts,
      description: label,
      enabled: keyed && opens,
    },
  )
  useShortcutOwner(shortcut, {
    id: action.id,
    tracker: appShortcuts,
    description: label,
    enabled: keyed && !opens,
  })
  const trigger = hideTrigger ? undefined : shortcut === undefined ? (
    content
  ) : (
    <>
      {content}
      <ShortcutHint keys={shortcut} className="ms-auto" />
    </>
  )
  const isOpen = open ?? ownOpen
  const offered = visible && (reason === undefined || hideTrigger)
  // Spec: an open dialog stays while its row stops offering the action, so its error isn't lost.
  if (input && isStandardSchema(input) && (isOpen || offered))
    return (
      <LazyActionFormDialog
        action={action}
        target={target}
        trigger={trigger}
        triggerVariant={variant ?? "outline"}
        open={isOpen}
        onOpenChange={setDialogOpen}
        onSuccess={state.announce}
        onDone={finish}
        {...(fields === undefined ? {} : { fields })}
        {...(defaults === undefined ? {} : { defaults })}
        {...(title === undefined ? {} : { title })}
        {...(description === undefined ? {} : { description })}
        {...(own === undefined ? {} : { labels: own })}
      >
        {form}
      </LazyActionFormDialog>
    )
  if (!visible) return null
  if (reason !== undefined && !hideTrigger)
    return (
      <Button
        variant={variant ?? (action.destructive ? "destructive" : "outline")}
        size={size}
        disabled
        focusableWhenDisabled
        tooltip={reason}
      >
        {content}
      </Button>
    )
  if (confirm) {
    const question = description ?? confirm.description
    const sentence = question ?? label
    const tone = action.destructive
      ? ({ tone: "destructive", agentConfirm: sentence } as const)
      : ({ tone: "default" } as const)
    return (
      <ConfirmDialog
        {...tone}
        title={title ?? confirm.title ?? label}
        description={question}
        labels={{ confirm: own?.submit ?? confirm.confirmLabel ?? label, cancel: confirm.cancelLabel ?? labels.cancel }}
        trigger={trigger}
        triggerVariant={variant}
        triggerDisabled={reason !== undefined}
        pending={state.isPending}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        controls={
          action.previews ? (
            <Suspense
              fallback={<LoadingState label={labels.governance.preview} variant="skeleton" rows={2} size="inline" />}
            >
              <ActionPreviewPanel action={action} target={target} enabled={isOpen} />
            </Suspense>
          ) : undefined
        }
        onConfirm={async () => finish(await state.runInDialog())}
        renderError={(error) => errorTextOf(layer, layer.errors.classify(error))}
      />
    )
  }
  if (hideTrigger) return null
  const button = (
    <Button
      variant={variant ?? "outline"}
      size={size}
      disabled={reason !== undefined}
      focusableWhenDisabled={reason !== undefined}
      tooltip={reason}
      loading={state.isPending}
      shortcut={action.options.shortcut}
      onClick={async () => finish(await state.run())}
    >
      {content}
    </Button>
  )
  return (
    <>
      {button}
      {failure && (
        <ConfirmDialog
          open
          onOpenChange={(next) => {
            if (!next) setFailure(undefined)
          }}
          title={action.failureText(failure) ?? labels.failed}
          description={errorTextOf(layer, failure)}
          labels={{ confirm: labels.retry, cancel: labels.close }}
          onConfirm={async () => finish(await state.runInDialog())}
          renderError={(error) => errorTextOf(layer, layer.errors.classify(error))}
        />
      )}
    </>
  )
}

export { ResourceActionAgent, ResourceActionButton, runActionNow, runsAtOnce, useRunAction }
export type { ActionDialogProps, AnyAction }
