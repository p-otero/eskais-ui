"use client"

import {
  ActionTargetKind,
  appShortcuts,
  failedError,
  failedTarget,
  Feedback,
  isBulkResult,
  isRefusal,
  Operation,
  schemaFields,
  ServiceFailure,
  unavailableError,
  type ActionTarget,
  type AnyAction,
  type AnyResource,
  type AppError,
  type BulkResult,
} from "@eskais/app-sdk"
import {
  invalidateAfter,
  resourceDetailKey,
  runAction,
  useAction,
  useDataLayer,
  useLocalized,
  type DataLayerValue,
} from "@eskais/app-sdk/react"
import { useQueryClient, type QueryClient } from "@tanstack/react-query"
import { createParts } from "@ui-sdk/react/primitive"
import { useMemo, useState, type ReactNode } from "react"

import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { FormDialog } from "@/components/ui/form-dialog"
import { ResourceFields } from "@/components/ui/resource-fields"
import { resourceAction, type ResourceActionHandle } from "@/components/ui/resource-primitive"
import { reasonOf } from "@/components/ui/resource-kit"
import { ShortcutHint } from "@/components/ui/shortcuts"
import { useAppShortcut, useShortcutOwner } from "@/components/ui/use-app-shortcut"
import { toast } from "@/components/ui/toast"
import { isRecord } from "@/lib/narrow"
import type { StandardSchemaV1 } from "@standard-schema/spec"

const { Root: ActionRoot } = createParts(resourceAction, { root: "span" })

type ActionDialogProps = {
  action: AnyAction
  /** The row or rows it runs on; none (a global action) by default. */
  target?: ActionTarget<unknown>
  children?: ReactNode
  variant?: "default" | "secondary" | "outline" | "ghost" | "destructive"
  size?: "default" | "sm"
  open?: boolean
  onOpenChange?: (open: boolean) => void
  onDone?: (result: unknown) => void
  hideTrigger?: boolean
}

function isStandard(value: unknown): value is StandardSchemaV1 {
  return isRecord(value) && isRecord(value["~standard"])
}

type Layer = Pick<DataLayerValue, "labels" | "session" | "i18n" | "errors">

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
  return layer.errors.text(error, layer.i18n, layer.labels.errors)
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
  toast.warning(layer.labels.bulkResult(result.succeeded.length, result.failed.length, layer.i18n?.code), {
    description: reasons.join("\n"),
    action: { label: layer.labels.retryFailed(result.failed.length, layer.i18n?.code), onAction: retry },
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
  const { action, layer } = toasting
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
  const count = isBulkResult(result) ? result.succeeded.length : (action.countOf(target) ?? 0)
  const text = action.successText(result, count)
  if (text !== undefined && layer.errors.successFeedback(action.options.feedback?.success) === Feedback.toast)
    toast.success(text, undoOf(toasting, result))
  return result
}

function runsAtOnce(action: AnyAction) {
  return action.confirm === undefined && action.options.input === undefined
}

function runActionNow(client: QueryClient, given: AnyAction, target: ActionTarget<unknown>, layer: Layer) {
  const action = given.in(layer.i18n)
  const run = async (_input?: unknown, options: { target?: ActionTarget<unknown>; idempotencyKey?: string } = {}) => {
    const chosen = options.target ?? target
    const allowed = action.check(chosen, layer.session, layer.labels.notAllowed)
    if (isRefusal(allowed)) throw unavailableError(action.id, allowed.reason)
    const { session, errors } = layer
    return runAction<unknown, unknown, unknown>(client, action, chosen, undefined, { ...options, session, errors })
  }
  return runWithToast({ action, target, run, layer, client }, undefined)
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
    run: state.run,
    layer,
    client,
    inDialog,
    ...(showDialog ? { showDialog } : {}),
    ...(onDone ? { onDone } : {}),
  })
  const run = (input?: unknown) => runWithToast(toasting(false), input)
  const runInDialog = async (input?: unknown) => {
    try {
      return await runWithToast(toasting(true), input)
    } catch (error) {
      throw wordedFailure(layer, error)
    }
  }
  return { ...state, run, runInDialog }
}

const noTarget: ActionTarget<unknown> = { kind: ActionTargetKind.none }

/**
 * Any `defineAction` as a button, for a record page, a toolbar or a card: it runs on `target` (a row, rows, or none
 * for a global action), behind a `ConfirmDialog` when it confirms and a `FormDialog` when it takes input. It shows
 * its pending state and a toast with Undo when it's done, words a failure by its reason, and puts back an
 * `optimistic` change that failed. When the action isn't allowed, the button is off and says why in its tooltip.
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
}: ActionDialogProps) {
  const layer = useDataLayer()
  const { labels } = layer
  const action = useLocalized(actionProp)
  const [failure, setFailure] = useState<AppError | undefined>()
  const state = useRunAction(action, target, setFailure, onDone)
  const reason = reasonOf(state.allowed)
  const finish = (result: unknown) => onDone?.(result)
  const content = children ?? action.label
  const input = action.options.input
  const confirm = action.confirm
  const shortcut = action.options.shortcut
  const opens = input !== undefined || confirm !== undefined
  const [ownOpen, setOwnOpen] = useState(false)
  const dialogOpen = open ?? (shortcut === undefined ? undefined : ownOpen)
  const setDialogOpen = (next: boolean) => {
    setOwnOpen(next)
    onOpenChange?.(next)
  }
  const keyed = shortcut !== undefined && !hideTrigger && reason === undefined
  useAppShortcut(shortcut, () => setDialogOpen(true), {
    id: action.id,
    tracker: appShortcuts,
    description: action.label,
    enabled: keyed && opens,
  })
  useShortcutOwner(shortcut, {
    id: action.id,
    tracker: appShortcuts,
    description: action.label,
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
  if (input && isStandard(input)) {
    const fields = schemaFields(input)
    return (
      <FormDialog
        messages={labels.issues}
        schema={input}
        title={confirm?.title ?? action.label}
        description={confirm?.description ?? action.description}
        trigger={trigger}
        triggerVariant={variant ?? "outline"}
        open={dialogOpen}
        onOpenChange={(next) => setDialogOpen(next)}
        submitLabel={confirm?.confirmLabel ?? action.label}
        cancelLabel={labels.cancel}
        onSubmit={async (values) => finish(await state.runInDialog(values))}
      >
        <ResourceFields fields={fields} context={{ row: undefined, values: {} }} />
      </FormDialog>
    )
  }
  if (confirm) {
    const sentence = confirm.description ?? action.label
    const tone = action.destructive
      ? ({ tone: "destructive", agentConfirm: sentence } as const)
      : ({ tone: "default" } as const)
    return (
      <ConfirmDialog
        {...tone}
        title={confirm.title ?? action.label}
        description={confirm.description}
        confirmLabel={confirm.confirmLabel ?? action.label}
        labels={{ cancel: labels.cancel }}
        trigger={trigger}
        triggerVariant={variant}
        triggerDisabled={reason !== undefined}
        triggerPending={state.pending}
        open={dialogOpen}
        onOpenChange={(next) => setDialogOpen(next)}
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
      loading={state.pending}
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
          confirmLabel={labels.retry}
          labels={{ cancel: labels.close }}
          onConfirm={async () => finish(await state.runInDialog())}
          renderError={(error) => errorTextOf(layer, layer.errors.classify(error))}
        />
      )}
    </>
  )
}

type ActionAgentProps = {
  action: AnyAction
  resource: AnyResource | undefined
  selection?: () => ActionTarget<unknown>
}

/**
 * The action for agents: a group named by the action's id (`customers.block`) whose `run({ target, input })` takes
 * `{ id }`, `{ ids }`, `"selection"` or nothing; it checks `can` on every row first, and a destructive one needs a
 * person's approval.
 */
function ResourceActionAgent({ action: actionProp, resource, selection }: ActionAgentProps) {
  const { labels, session, errors, i18n } = useDataLayer()
  const action = useLocalized(actionProp)
  const client = useQueryClient()
  const state = useAction(action)
  const handle = useMemo<ResourceActionHandle>(() => {
    const rowsOf = async (ids: readonly unknown[]): Promise<unknown[]> => {
      if (!resource) return []
      return Promise.all(
        ids.map((raw) => {
          const id: unknown = resource.parseId(String(raw))
          return client.fetchQuery<unknown>({
            queryKey: resourceDetailKey(resource, resource.idKey(id)),
            queryFn: ({ signal }) => resource.service.get(id, { signal, session }),
            staleTime: resource.staleTime,
          })
        }),
      )
    }
    const targetOf = async (raw: unknown): Promise<ActionTarget<unknown>> => {
      if (raw === "selection" && selection) return selection()
      if (isRecord(raw) && raw.id !== undefined) {
        const [row] = await rowsOf([raw.id])
        return { kind: ActionTargetKind.row, row }
      }
      if (isRecord(raw) && Array.isArray(raw.ids)) return { kind: ActionTargetKind.rows, rows: await rowsOf(raw.ids) }
      return { kind: ActionTargetKind.none }
    }
    return {
      gate: () => reasonOf(action.check({ kind: ActionTargetKind.none }, session, labels.notAllowed)),
      async run(raw, input) {
        const target = await targetOf(raw)
        const allowed = action.check(target, session, labels.notAllowed)
        if (isRefusal(allowed)) throw unavailableError(action.id, allowed.reason)
        try {
          const result: unknown = await state.run(input, { target })
          return result
        } catch (error) {
          const failure = errors.classify(error)
          throw failedError(action.id, `${errors.text(failure, i18n, labels.errors)} (${failure.reason})`, error)
        }
      },
    }
  }, [action, resource, selection, client, session, labels, state, errors, i18n])
  return (
    <ActionRoot
      handle={handle}
      actionId={action.id}
      aria-label={action.id}
      data-slot="resource-action-agent"
      className="sr-only"
      {...(action.destructive ? { "data-agent-confirm": action.confirm?.description ?? action.label } : {})}
    />
  )
}

export { ResourceActionAgent, ResourceActionButton, runActionNow, runsAtOnce, useRunAction }
export type { ActionDialogProps, AnyAction }
