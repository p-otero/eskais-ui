import { doneOf, errorEventOf, type ActionDone, type ActionErrorEvent } from "../action/action-done.ts"
import { NoticeTone, type Notice, type Notify } from "./notice.ts"
import type { QueryClient } from "@tanstack/query-core"

import { checkAction, type Action, type ActionTarget, type AnyAction } from "../action/action.ts"
import type { OutcomeWays } from "../action/action-outcome.ts"
import type { ActionResult } from "../action/action-result.ts"
import { failedRun } from "../action/failed-run.ts"
import { failedRows, isBulkResult, type BulkResult } from "../action/bulk.ts"
import { AgentPolicy, ErrorReason, FeedbackPlace, Operation, TargetKind } from "../core/constants.ts"
import { ActionRefusedError, isAllowed, tookTheCall } from "../core/decision.ts"
import { warnInDevelopment } from "../core/development.ts"
import { resolveText } from "../i18n/locale.ts"
import { ServiceFailure } from "../core/errors.ts"
import type { AppError } from "../errors/define-errors.ts"
import { onTarget } from "../action/action-on.ts"
import { attemptAction } from "./action-controller.ts"
import { invalidateAfter } from "./resource-cache.ts"
import type { DataLayerValue } from "./data-layer.tsx"
import { actionTargetOf, type ActionOn } from "../action/action-on.ts"
import { actionLabelsOf } from "../i18n/labels.ts"

/** How a notice reads: done, done in part, or failed. */
/** A confirmation's words, each replacing the action's own. */
export type ConfirmWords = { title: string; description: string; confirmLabel: string; cancelLabel: string }

/**
 * What one screen changes of how its actions behave, keyed by the action's id or the resource's verb (`remove`). It
 * changes what a person sees there, never the action: an agent's step still asks its person.
 */
export type ActionOverrides = {
  /** `false` runs it on a person's press without asking; words replace the confirmation's. */
  confirm?: Readonly<Record<string, false | Partial<ConfirmWords>>> | undefined
  /** `false` leaves Undo out of its notice. */
  undo?: Readonly<Record<string, false>> | undefined
  /** `false` leaves its `optimistic` change out: the rows change once the server answers. */
  optimistic?: Readonly<Record<string, false>> | undefined
  /** `false` shows no notice when it's done; a sentence replaces its `success`. */
  success?: Readonly<Record<string, false | string>> | undefined
}

/** The parts of the `DataLayer` a run reads. */
export type NoticeLayer = Pick<DataLayerValue, "session" | "locale" | "errors" | "audit"> &
  Partial<Pick<DataLayerValue, "router" | "feedback" | "app" | "dialogs">>

type RunOptions = { on?: ActionOn<unknown>; idempotencyKey?: string; joined?: () => void }

/** One action's run with what tells the person about it, and what it resolves with. */
export type NoticeRun<R = unknown> = {
  action: AnyAction
  target: ActionTarget<unknown>
  run: (input?: unknown, options?: RunOptions) => Promise<R>
  layer: NoticeLayer
  /** Without one (a hook outside a `QueryClientProvider`), an undo refreshes nothing. */
  client: QueryClient | undefined
  notify: Notify
  /** The run started in a dialog, which shows its error: no notice for it. */
  inDialog?: boolean
  /** The screen shows an error whose place is `inline` beside its control: no notice for it. */
  inline?: boolean
  /** Shows an error whose place is a dialog; a notice without it. */
  /** Shows an error whose place is a dialog, with the action's `error` words for it when it has some. */
  showDialog?: (error: AppError, title: string | undefined) => void
  /** After each run that's done, a retry of a bulk action's failed rows from its notice too. */
  onSuccess?: (result: R) => void
  /** After each run that failed. */
  onError?: (error: AppError) => void
  overrides?: ActionOverrides | undefined
}

// Spec: the failures with nothing more to say than "it failed", where the app's `feedback.error.message` words it.
const genericReasons: ReadonlySet<string> = new Set([ErrorReason.server, ErrorReason.unknown])

/** An error's sentence in the layer's language and words. */
export function errorTextOf(layer: NoticeLayer, error: AppError): string {
  return layer.errors.text(error, layer.locale, actionLabelsOf(layer.locale).errors)
}

/** What a run's notices need to go on from a reply: the layer, its client, and who shows a notice. */
export type NoticeScreen = Pick<NoticeRun, "layer" | "client" | "notify">

/** `navigate` through the layer's router, and `run` for another action through its own path. */
export function outcomeWaysOf(from: NoticeScreen, id: string): OutcomeWays {
  return {
    navigate: (to) => {
      if (from.layer.router) from.layer.router.navigate(to)
      else warnInDevelopment(`${id} navigates to ${to}, and the DataLayer has no router.`)
    },
    run: (other, { on, input } = {}) => {
      runFromOutcome(from, other, on, input)
    },
  }
}

function screenOf<R>(running: NoticeRun<R>, target: ActionTarget<unknown>, input: unknown, count?: number) {
  return {
    row: target.kind === TargetKind.row ? target.row : undefined,
    input,
    count: count ?? running.action.countOf(target),
    ...outcomeWaysOf(running, running.action.id),
  }
}

/** Shows a notice in the layer's toasts: for a hook given no `notify`. */
export function layerNotify(layer: Pick<DataLayerValue, "feedback">, id: string): Notify {
  return (notice) => {
    layer.feedback.show(notice, FeedbackPlace.toast, id)
  }
}

/** The words of a done run that says nothing of its own: the app's `feedback.success`, else the catalog's `done`. */
export function doneWordsOf(layer: NoticeLayer): string {
  return resolveText(layer.app?.feedback.success?.message, layer.locale) ?? actionLabelsOf(layer.locale).done
}

// Spec: another action runs through its own path: its `can`, its form when it needs input, its confirmation.
function runFromOutcome(from: NoticeScreen, other: AnyAction, on: ActionOn<unknown>, input: unknown) {
  const { layer, client, notify } = from
  const action = other.in(layer.locale)
  const target = actionTargetOf(on)
  const decision = checkAction(action, target, { session: layer.session })
  if (!isAllowed(decision)) {
    notify({ tone: NoticeTone.error, title: decision.reason })
    return
  }
  const { dialogs } = layer
  if (action.options.input !== undefined && input === undefined) {
    if (dialogs) void dialogs.action({ action: other, on }).catch(() => undefined)
    else warnInDevelopment(`${action.id} takes input, and the DataLayer has no dialog host to ask for it.`)
    return
  }
  const go = () => attemptNow(other, { on, client, layer, notify }, input).catch(() => undefined)
  const words = action.confirmFor(target)
  if (words === undefined || !dialogs) {
    void go()
    return
  }
  const label = action.labelFor(target.kind === TargetKind.row ? target.row : undefined)
  void dialogs
    .confirm({
      title: words.title ?? label,
      ...(words.description === undefined ? {} : { description: words.description }),
      confirmLabel: words.confirmLabel ?? label,
      ...(words.cancelLabel === undefined ? {} : { cancelLabel: words.cancelLabel }),
      ...(words.tone === undefined ? {} : { tone: words.tone }),
      ...(action.agent === AgentPolicy.ask ? { agentConfirm: words.description ?? words.title ?? label } : {}),
      ...(action.agent === AgentPolicy.never ? { agentHidden: true } : {}),
    })
    .then((confirmed) => (confirmed ? go() : undefined))
    .catch(() => undefined)
}

/** Tells the person why it failed, unless the place is a dialog's or none; a 202 says why it waits instead. */
export function reportFailure<R>(
  running: NoticeRun<R>,
  error: AppError,
  pending: boolean,
  input: unknown,
  target = running.target,
) {
  const { action, layer } = running
  const app = layer.app?.feedback.error
  const place = layer.errors.place(error, { operation: Operation.mutation, place: app?.place })
  if (place === FeedbackPlace.silent || running.inDialog === true) return
  if (place === FeedbackPlace.inline && running.inline === true) return
  if (pending) {
    // Spec: a 202 isn't a failure: the backend took the call and a person decides it, so the notice says why it waits.
    running.notify({ tone: NoticeTone.warning, title: errorTextOf(layer, error) })
    return
  }
  const own = action.errorWords(error, screenOf(running, target, input))
  if (own === false) return
  if (place === FeedbackPlace.dialog && running.showDialog) {
    running.showDialog(error, own)
    return
  }
  const reverted = action.options.optimistic !== undefined && action.options.resource !== undefined
  const labels = actionLabelsOf(layer.locale)
  const generic = error.serverMessage === undefined && genericReasons.has(error.reason)
  const appWords = generic ? (resolveText(app?.message, layer.locale) ?? labels.failed) : undefined
  const notice: Notice = {
    tone: NoticeTone.error,
    title: own ?? appWords ?? errorTextOf(layer, error),
    description: reverted ? labels.reverted : undefined,
  }
  if (place === FeedbackPlace.page && layer.feedback) layer.feedback.show(notice, place, action.id)
  else running.notify(notice)
}

function reportBulk<R>(running: NoticeRun<R>, result: BulkResult<unknown>, input: unknown) {
  const { action, layer } = running
  const resource = action.options.resource
  const reasons = result.failed.slice(0, 3).map((entry) => {
    const title = resource ? resource.title(entry.row) : undefined
    const text = errorTextOf(layer, entry.error)
    return title === undefined ? text : `${title}: ${text}`
  })
  const key = result.idempotencyKey
  const retry = () => {
    void runWithNotice(running, input, {
      on: failedRows(result),
      ...(key === undefined ? {} : { idempotencyKey: key }),
    }).catch(() => undefined)
  }
  running.notify({
    tone: NoticeTone.warning,
    title: actionLabelsOf(layer.locale).bulkResult(result.succeeded.length, result.failed.length, layer.locale.code),
    description: reasons.join("\n"),
    action: {
      label: actionLabelsOf(layer.locale).retryFailed(result.failed.length, layer.locale.code),
      onAction: retry,
    },
  })
}

function undoOf<R>({ action, target, layer, client, overrides }: NoticeRun<R>, result: R) {
  const undo = action.options.undo
  if (!undo || overrides?.undo?.[action.id] === false) return undefined
  const revert = async () => {
    await undo(target, result, { signal: new AbortController().signal, session: layer.session })
    if (client !== undefined) await invalidateAfter(client, action)
  }
  return {
    label: actionLabelsOf(layer.locale).undo,
    onAction: () => {
      void revert()
    },
  }
}

/**
 * Tells the person an action is done, with Undo when it has one: its `success`, else the app's `feedback.success`.
 * `words` are the ones a form already chose for this run, so its `success` isn't asked twice.
 */
export function announceSuccess<R>(
  running: NoticeRun<R>,
  result: R,
  input?: unknown,
  words?: { readonly text: string | false | undefined },
): void {
  const { action, layer, target } = running
  const own = running.overrides?.success?.[action.id]
  if (own === false) return
  layer.feedback?.clear(action.id)
  const count = isBulkResult(result) ? result.succeeded.length : undefined
  const said = own ?? (words ? words.text : action.successWords(result, screenOf(running, target, input, count)))
  if (said === false) return
  const text = said ?? doneWordsOf(layer)
  const place = layer.app?.feedback.success?.place ?? FeedbackPlace.toast
  const notice = { tone: NoticeTone.success, title: text, action: undoOf(running, result) }
  if (place === FeedbackPlace.page) layer.feedback?.show(notice, place, action.id)
  else if (place === FeedbackPlace.toast) running.notify(notice)
}

/**
 * Runs it and tells the person how it ended: done (with Undo), done for some rows (with a retry of the others), or
 * failed (an `optimistic` change put back), then calls `onSuccess` or `onError`. A press that joins an identical run
 * already going tells nothing: the first one does. Rejects with the failure, after its notice.
 */
export async function runWithNotice<R>(running: NoticeRun<R>, input: unknown, options: RunOptions = {}): Promise<R> {
  const target = options.on === undefined ? running.target : actionTargetOf(options.on)
  const { action, layer } = running
  let joined = false
  const failed = (raw: unknown) => {
    if (joined) return
    const error = action.failureOf(layer.errors.classify(raw))
    reportFailure(running, error, tookTheCall(raw), input, target)
    if (!tookTheCall(raw)) running.onError?.(error)
  }
  let result: R
  try {
    result = await running.run(input, {
      ...options,
      joined: () => {
        joined = true
      },
    })
  } catch (error) {
    failed(error)
    throw error
  }
  if (joined) return result
  const only = isBulkResult(result) && result.succeeded.length === 0 ? result.failed : []
  if (only.length === 1) {
    const failure = new ServiceFailure(only[0]!.error)
    failed(failure)
    throw failure
  }
  if (isBulkResult(result) && result.failed.length > 0) reportBulk(running, result, input)
  else announceSuccess({ ...running, target }, result, input)
  running.onSuccess?.(result)
  return result
}

/** Whether pressing it runs it: it neither confirms nor takes input. */
export function runsAtOnce(action: AnyAction): boolean {
  return action.confirm === undefined && action.options.input === undefined
}

/** What `runActionNow` takes: what it acts on, the `DataLayer` and its query client, and who shows its notice. */
export type RunNowOptions<T, R> = {
  /** The row, the rows or a list's selection it runs on; nothing for a global action. */
  on?: ActionOn<T>
  client: QueryClient | undefined
  /** `useDataLayer()`, or a copy with another `session` (an agent's). */
  layer: NoticeLayer
  /** Shows its notice: the app's toast. */
  notify: Notify
  /** Called with `{ action, id, result, is }` once it's done, also after a retry of a bulk action's failed rows. */
  onSuccess?: ((done: ActionDone<Action<T, unknown, R>>) => void) | undefined
  /** Called with `{ action, id, error }` when it fails. */
  onError?: ((failed: ActionErrorEvent<Action<T, unknown, R>>) => void) | undefined
  overrides?: ActionOverrides | undefined
}

/** `runActionNow` that rejects with the failure after its notice, for App SDK's own parts. */
export async function attemptNow<T, I, R, E extends string | number = never>(
  given: Action<T, I, R, E>,
  { on, client, layer, notify, onSuccess, onError, overrides }: RunNowOptions<T, R>,
  input?: unknown,
): Promise<R> {
  const action = given.in(layer.locale)
  const target = actionTargetOf(on)
  const run = async (sent?: unknown, options: RunOptions = {}) => {
    const { session, errors, audit, router } = layer
    return attemptAction(client, action, onTarget(target, options.on), sent, {
      idempotencyKey: options.idempotencyKey,
      session,
      router,
      errors,
      audit,
      optimistic: overrides?.optimistic?.[action.id] !== false,
      joined: options.joined,
    })
  }
  return runWithNotice<R>(
    {
      action,
      target,
      run,
      layer,
      client,
      notify,
      overrides,
      ...(onSuccess ? { onSuccess: (result: R) => onSuccess(doneOf<Action<T, unknown, R>>(given, result)) } : {}),
      ...(onError ? { onError: (error: AppError) => onError(errorEventOf<Action<T, unknown, R>>(given, error)) } : {}),
    },
    input,
  )
}

/**
 * Runs an action that takes no input on `on` (a row, rows or `view.selection.on(rows)`) and tells the person how it
 * ended, through the one path: `runActionNow(markPaid, { on: order, client, layer, notify })`. Never rejects:
 * `{ ok: true, value }`, or `{ ok: false, reason, message }` after its notice; `throwIfFailed` turns a failure into an
 * agent step's error.
 */
export function runActionNow<T, I, R, E extends string | number = never>(
  given: Action<T, I, R, E>,
  options: RunNowOptions<NoInfer<T>, NoInfer<R>>,
): Promise<ActionResult<R, E>> {
  const { layer } = options
  return attemptNow(given, options).then(
    (value): ActionResult<R, E> => ({ ok: true, value }),
    (failure: unknown) => {
      const error = given.failureOf(layer.errors.classify(failure))
      const message = failure instanceof ActionRefusedError ? failure.decision.reason : errorTextOf(layer, error)
      return failedRun<E>(failure, error, message, (failed) => layer.errors.fieldTexts(failed, layer.locale))
    },
  )
}
