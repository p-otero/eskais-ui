"use client"

import {
  ActionTargetKind,
  appShortcuts,
  isRefusal,
  schemaFields,
  toServiceError,
  unavailableError,
  type ActionTarget,
  type AnyAction,
  type AnyResource,
} from "@eskais/app-sdk"
import { invalidateAfter, resourceDetailKey, useAction, useDataLayer, useLocalized } from "@eskais/app-sdk/react"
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
  target: ActionTarget<unknown>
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

type Toasting = {
  action: AnyAction
  target: ActionTarget<unknown>
  run: (input?: unknown) => Promise<unknown>
  labels: ReturnType<typeof useDataLayer>["labels"]
  session: ReturnType<typeof useDataLayer>["session"]
  client: QueryClient
}

function undoOf({ action, target, labels, session, client }: Toasting, result: unknown) {
  const undo = action.options.undo
  if (!undo) return {}
  const revert = async () => {
    await undo(target, result, { signal: new AbortController().signal, session })
    await invalidateAfter(client, action)
  }
  return { action: { label: labels.undo, onAction: () => void revert() } }
}

async function runWithToast(toasting: Toasting, input: unknown) {
  const { action, target, labels } = toasting
  let result: unknown
  try {
    result = await toasting.run(input)
  } catch (error) {
    const failure = toServiceError(error)
    toast.error(action.failureText(failure) ?? labels.failed, { description: failure.message })
    throw error
  }
  const text = action.successText(result, action.countOf(target) ?? 0)
  if (text !== undefined) toast.success(text, undoOf(toasting, result))
  return result
}

function runsAtOnce(action: AnyAction) {
  return action.confirm === undefined && action.options.input === undefined
}

function runActionNow(
  client: QueryClient,
  given: AnyAction,
  target: ActionTarget<unknown>,
  layer: Pick<ReturnType<typeof useDataLayer>, "labels" | "session" | "i18n">,
) {
  const action = given.in(layer.i18n)
  const run = async () => {
    const allowed = action.check(target, layer.session, layer.labels.notAllowed)
    if (isRefusal(allowed)) throw unavailableError(action.id, allowed.reason)
    const result: unknown = await action.execute(target, await action.parseInput(undefined), { session: layer.session })
    await invalidateAfter(client, action)
    return result
  }
  return runWithToast({ action, target, run, labels: layer.labels, session: layer.session, client }, undefined)
}

function useRunAction(given: AnyAction, target: ActionTarget<unknown>) {
  const { labels, session } = useDataLayer()
  const client = useQueryClient()
  const action = useLocalized(given)
  const state = useAction(action, target)
  const run = (input?: unknown) => runWithToast({ action, target, run: state.run, labels, session, client }, input)
  return { ...state, run }
}

/**
 * The action's trigger: a button that runs it, behind a `ConfirmDialog` when it confirms and a `FormDialog` when it
 * takes input. When the action isn't allowed, the button is off and says why in its tooltip.
 */
function ResourceActionButton({
  action: actionProp,
  target,
  children,
  variant,
  size = "sm",
  open,
  onOpenChange,
  onDone,
  hideTrigger = false,
}: ActionDialogProps) {
  const { labels } = useDataLayer()
  const action = useLocalized(actionProp)
  const state = useRunAction(action, target)
  const reason = reasonOf(state.allowed)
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
        onSubmit={async (values) => onDone?.(await state.run(values))}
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
        onConfirm={async () => onDone?.(await state.run())}
      />
    )
  }
  if (hideTrigger) return null
  return (
    <Button
      variant={variant ?? "outline"}
      size={size}
      disabled={reason !== undefined}
      focusableWhenDisabled={reason !== undefined}
      tooltip={reason}
      loading={state.pending}
      shortcut={action.options.shortcut}
      onClick={async () => onDone?.(await state.run())}
    >
      {content}
    </Button>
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
  const { labels, session } = useDataLayer()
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
        const result: unknown = await state.run(input, { target })
        return result
      },
    }
  }, [action, resource, selection, client, session, labels.notAllowed, state])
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
