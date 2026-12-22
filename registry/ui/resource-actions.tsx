"use client"

import { actionTargetOf, appShortcuts, doneOf, errorEventOf, isStandardSchema } from "@eskais/app-sdk/blocks"
import { dataLabelsOf } from "@eskais/app-sdk"
import { AgentPolicy } from "@eskais/app-sdk"
import { DecisionKind, TargetKind, type ActionOn, type Action, type AnyAction, type AppError } from "@eskais/app-sdk"
import {
  type ActionDone,
  type ActionErrorEvent,
  useDataLayer,
  useErrorText,
  useLabels,
  useLocalized,
  useNoticedAction,
} from "@eskais/app-sdk/react"
import { type ActionOverrides } from "@eskais/app-sdk/blocks/react"
import { useMemo, useState, type ReactNode } from "react"

import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { ResourceActionAgent } from "@/components/ui/resource-action-agent"
import type { ActionFormDefaults } from "@/components/ui/resource-action-form"
import { LazyActionFormDialog } from "@/components/ui/resource-action-form-lazy"
import { showNotice } from "@/components/ui/resource-notice"
import { ShortcutHint } from "@/components/ui/shortcuts"
import { useAppShortcut, useShortcutOwner } from "@/components/ui/use-app-shortcut"

/** The looks an action's button takes: Button's, without the link. */
const ResourceActionButtonVariant = {
  default: "default",
  secondary: "secondary",
  outline: "outline",
  ghost: "ghost",
  destructive: "destructive",
} as const
type ResourceActionButtonVariant = (typeof ResourceActionButtonVariant)[keyof typeof ResourceActionButtonVariant]

const ResourceActionButtonSize = { default: "default", sm: "sm" } as const
type ResourceActionButtonSize = (typeof ResourceActionButtonSize)[keyof typeof ResourceActionButtonSize]

type ActionDialogProps<T = unknown, I = unknown, R = unknown, E extends string | number = never> = {
  action: Action<T, I, R, E>
  /** The row or rows it runs on, or `view.selection.on(rows)`; none (a global action) by default. */
  on?: ActionOn<T>
  /** The trigger's content; the action's label for the target by default. */
  children?: ReactNode
  /** For an action with `input`: the input fields its form shows, by key. All of them by default. */
  fields?: readonly string[]
  /** For an action with `input`: fields of its own instead of the input's, as `FormField`s. */
  form?: ReactNode
  /** For an action with `input`: what its form opens with, over the action's own `defaults`. */
  defaults?: ActionFormDefaults<I>
  /** The dialog's title; the confirmation's, else the action's label, by default. */
  title?: string
  description?: string
  labels?: {
    /** The button that does it, in the dialog: the confirmation's, else the action's label, by default. */
    submit?: string
  }
  variant?: ResourceActionButtonVariant
  size?: ResourceActionButtonSize
  open?: boolean
  onOpenChange?: (open: boolean) => void
  /** After each run that went through, with `{ action, id, result, is }`, as every `onSuccess`. */
  onSuccess?: (done: ActionDone<Action<T, unknown, R>>) => void
  /** After each run that failed, with `{ action, id, error }`; a call the backend holds (its 202) isn't one. */
  onError?: (failed: ActionErrorEvent<Action<T, unknown, R>>) => void
  hideTrigger?: boolean
} & ActionOverrides

/**
 * Any `defineAction` as a button: behind a `ConfirmDialog` when it confirms and a `FormDialog` when it takes input,
 * with a toast and Undo when it's done, and an `optimistic` change put back when it fails. When the action isn't
 * allowed, the button is off and says why in its tooltip.
 */
function ResourceActionButton<T, I, R, E extends string | number = never>(props: ActionDialogProps<T, I, R, E>) {
  const button = <ActionButton {...props} />
  // Spec: an action agents may never run stays out of their snapshot, whichever part draws it.
  return props.action.agent === AgentPolicy.never ? (
    <span data-agent-hidden="" className="contents">
      {button}
    </span>
  ) : (
    button
  )
}

function ActionButton<T, I, R, E extends string | number = never>({
  action: actionProp,
  on,
  children,
  variant,
  size = "sm",
  open,
  onOpenChange,
  onSuccess,
  onError,
  hideTrigger = false,
  fields,
  form,
  defaults,
  title,
  description,
  labels: own,
  ...overrides
}: ActionDialogProps<T, I, R, E>) {
  const { errors } = useDataLayer()
  const labels = useLabels(dataLabelsOf)
  const errorText = useErrorText()
  const action = useLocalized(actionProp)
  const [failure, setFailure] = useState<{ error: AppError; title: string | undefined } | undefined>()
  const target = useMemo(() => actionTargetOf(on), [on])
  const state = useNoticedAction(action, {
    on,
    notify: showNotice,
    showDialog: (error, words) => {
      setFailure({ error, title: words })
    },
    onSuccess,
    onError,
    overrides,
  })
  const reason = state.decision.kind === DecisionKind.allowed ? undefined : state.decision.reason
  const { visible } = state
  const label = action.labelFor(target.kind === TargetKind.row ? target.row : undefined)
  const content = children ?? label
  const input = action.options.input
  const ownWords = overrides.confirm?.[action.id]
  const asked = action.confirmFor(target)
  const confirm = ownWords === false || asked === undefined ? undefined : { ...asked, ...ownWords }
  const agentAsks = action.agent === AgentPolicy.ask && confirm === undefined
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
        on={on}
        trigger={trigger}
        triggerVariant={variant ?? "outline"}
        open={isOpen}
        onOpenChange={setDialogOpen}
        announce={(result, message) => {
          state.announce(result, message ?? false)
        }}
        {...(onSuccess === undefined
          ? {}
          : {
              onSuccess: (done: ActionDone<Action<T, I, R, E>>) => {
                onSuccess(doneOf<Action<T, unknown, R>>(action, done.result))
              },
            })}
        {...(onError === undefined
          ? {}
          : {
              onError: (failed: ActionErrorEvent<Action<T, I, R, E>>) => {
                onError(errorEventOf<Action<T, unknown, R>>(action, failed.error))
              },
            })}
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
    const asks = action.agent === AgentPolicy.ask ? { agentConfirm: sentence } : {}
    const tone = action.destructive
      ? ({ tone: "destructive", agentConfirm: sentence } as const)
      : ({ tone: "default", ...asks } as const)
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
        onConfirm={async () => {
          await state.runInDialog()
        }}
        renderError={(error) => errorText(errors.classify(error))}
        agentHidden={action.agent === AgentPolicy.never}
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
      {...(agentAsks ? { "data-agent-confirm": asked?.description ?? asked?.title ?? label } : {})}
      onClick={() => state.run()}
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
          title={failure.title ?? labels.failed}
          description={errorText(failure.error)}
          labels={{ confirm: labels.retry, cancel: labels.close }}
          agentHidden={action.agent === AgentPolicy.never}
          onConfirm={async () => {
            await state.runInDialog()
          }}
          renderError={(error) => errorText(errors.classify(error))}
        />
      )}
    </>
  )
}

export { ResourceActionAgent, ResourceActionButton, ResourceActionButtonSize, ResourceActionButtonVariant, showNotice }
export type { ActionDialogProps, AnyAction }
