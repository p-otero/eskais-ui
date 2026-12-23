import type { ActionErrorEvent } from "../action/action-done.ts"
import type { QueryClient } from "@tanstack/query-core"

import { checkAction, type ActionTarget, type AnyAction } from "../action/action.ts"
import { isAction } from "../action/is-action.ts"
import { onOfTarget } from "../action/action-on.ts"
import { AgentPolicy, TargetKind } from "../core/constants.ts"
import { reasonOf, type Decision } from "../core/decision.ts"
import type { ActionEntryLike } from "../action/action-done.ts"
import { attemptNow, runsAtOnce, type ActionOverrides, type NoticeLayer } from "./action-notice.ts"
import type { Notify } from "./notice.ts"
import { actionLabelsOf } from "../i18n/labels.ts"

/** The ids of the items a resource gives beside the app's actions. */
export const ResourceItem = {
  open: "$open",
  edit: "$edit",
  history: "$history",
  remove: "$remove",
  create: "$create",
} as const
export type ResourceItem = (typeof ResourceItem)[keyof typeof ResourceItem]

/** Props for a button: spread them on it. */
export type ActionButtonProps = {
  disabled: boolean
  /** Why it can't run now: the registry's `Button` shows it in a tooltip and stays focusable. */
  title?: string
  "aria-busy"?: true
  /** Set when its `can` answers `Hidden`: the button stays out of the page instead of showing off. */
  hidden?: true
  "data-agent-confirm"?: string
  /** Set for an action with `agent: AgentPolicy.never`: agents don't see it. */
  "data-agent-hidden"?: ""
  /** Returns the run when it runs at once, for a part that waits on it. */
  onClick: () => Promise<unknown> | undefined
}

/** Props for a menu item: spread them on it. `onSelect` returns the run when the item runs at once. */
export type ActionMenuItemProps = {
  value: string
  disabled: boolean
  "data-agent-confirm"?: string
  "data-agent-hidden"?: ""
  onSelect: () => Promise<unknown> | undefined
}

/** One thing a part offers: its words, what the checks say, and the props that do it. */
export type ActionItem<E extends ActionEntryLike = AnyAction> = {
  /** The action's id, or one of `ResourceItem`. */
  id: string
  label: string
  decision: Decision
  /** Why it can't run now; `undefined` when it can. */
  reason: string | undefined
  destructive: boolean
  /** The app's action, as the list gave it; `undefined` for the resource's own items. */
  entry: E | undefined
  /** For a button. */
  props: ActionButtonProps
  /** For a menu item. */
  itemProps: ActionMenuItemProps
}

export const actionOfEntry = (entry: ActionEntryLike): AnyAction => (isAction(entry) ? entry : entry.action)

/** An item from its decision and what pressing it does. */
export function itemOf<E extends ActionEntryLike>(
  parts: {
    id: string
    label: string
    decision: Decision
    destructive?: boolean
    entry?: E | undefined
    agentConfirm?: string
    agentHidden?: boolean
  },
  press: () => Promise<unknown> | undefined,
  pending: boolean,
): ActionItem<E> {
  const reason = reasonOf(parts.decision)
  const disabled = reason !== undefined || pending
  const confirm = {
    ...(parts.agentConfirm === undefined ? {} : { "data-agent-confirm": parts.agentConfirm }),
    ...(parts.agentHidden === true ? { "data-agent-hidden": "" as const } : {}),
  }
  return {
    id: parts.id,
    label: parts.label,
    decision: parts.decision,
    reason,
    destructive: parts.destructive ?? false,
    entry: parts.entry,
    props: {
      disabled,
      ...(reason === undefined ? {} : { title: reason }),
      ...(pending ? { "aria-busy": true } : {}),
      ...confirm,
      onClick: press,
    },
    itemProps: { value: parts.id, disabled: reason !== undefined, ...confirm, onSelect: press },
  }
}

/** What the hooks need to run an action that runs at once and open one that asks first. */
export type EntryContext = {
  client: QueryClient
  layer: NoticeLayer
  notify: Notify | undefined
  pending: ReadonlySet<string>
  setPending: (id: string, running: boolean) => void
  open: (id: string) => void
  onSuccess?: ((action: AnyAction, result: unknown) => void) | undefined
  onError?: ((failed: ActionErrorEvent) => void) | undefined
  overrides?: ActionOverrides | undefined
}

const silent: Notify = () => undefined

/**
 * The items for the app's actions on `target`: those `visible` leaves out aren't listed, and each says why it can't run.
 * One that confirms or takes input opens; the others run, with their notice.
 */
export function entryItems<E extends ActionEntryLike>(
  entries: readonly E[],
  target: ActionTarget<unknown>,
  context: EntryContext,
): ActionItem<E>[] {
  const { layer } = context
  return entries.flatMap((entry) => {
    const action = actionOfEntry(entry).in(layer.locale)
    if (!action.visibleFor(target, { session: layer.session })) return []
    const decision = checkAction(action, target, {
      session: layer.session,
      notAllowed: actionLabelsOf(layer.locale).notAllowed,
    })
    const unconfirmed = context.overrides?.confirm?.[action.id] === false && action.options.input === undefined
    const atOnce = runsAtOnce(action) || unconfirmed
    const label = action.labelFor(target.kind === TargetKind.row ? target.row : undefined)
    const words = action.confirmFor(target)
    const asks =
      action.agent === AgentPolicy.ask || unconfirmed ? (words?.description ?? words?.title ?? label) : undefined
    const press = () => {
      if (!atOnce) {
        context.open(action.id)
        return undefined
      }
      context.setPending(action.id, true)
      return attemptNow(action, {
        on: onOfTarget(target),
        client: context.client,
        layer,
        notify: context.notify ?? silent,
        onSuccess: context.onSuccess === undefined ? undefined : (done) => context.onSuccess?.(action, done.result),
        onError: context.onError === undefined ? undefined : (failed) => context.onError?.(failed),
        overrides: context.overrides,
      }).finally(() => {
        context.setPending(action.id, false)
      })
    }
    return [
      itemOf(
        {
          id: action.id,
          label,
          decision,
          destructive: action.destructive,
          entry,
          ...(atOnce && asks !== undefined ? { agentConfirm: asks } : {}),
          agentHidden: action.agent === AgentPolicy.never,
        },
        press,
        context.pending.has(action.id),
      ),
    ]
  })
}
