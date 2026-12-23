import { controllerInternals, scopeControllers, type AnyController, type ControllerScope } from "./controller.ts"

/** Work a controller still waits for, as a test's `pending()` and a `settled({ timeoutMs })` that ran out name it. */
export type PendingWork = {
  /** The controller's `name` (`list`, `record`, …, `controller` without one). */
  readonly controller: string
  /** The key of the resource it reads, when it reads one. */
  readonly resource: string | undefined
  /** What it waits for: a request's query key, or what `isBusy` describes. */
  readonly work: string
}

export type SettledOptions = {
  /** Rejects with a `SettledTimeoutError` naming what is still pending after this many milliseconds. */
  timeoutMs?: number | undefined
}

/** A `settled({ timeoutMs })` that ran out: `pending` holds what it still waited for. */
export class SettledTimeoutError extends Error {
  override name = "SettledTimeoutError"
  readonly pending: readonly PendingWork[]

  constructor(timeoutMs: number, pending: readonly PendingWork[]) {
    const still = pending.length === 0 ? "nothing a controller reports" : pending.map(describePending).join("; ")
    super(`settled() timed out after ${String(timeoutMs)} ms. Still pending: ${still}.`)
    this.pending = pending
  }
}

function describePending(work: PendingWork): string {
  const owner = work.resource === undefined ? work.controller : `${work.controller} of ${work.resource}`
  return `${owner}: ${work.work}`
}

function pendingOf(controller: object): PendingWork[] {
  const inside = controllerInternals.get(controller)
  if (inside === undefined) return []
  const [options, tracks, busy, children] = inside
  const owner = { controller: options.name ?? "controller", resource: options.resource }
  return [
    ...Array.from(tracks, () => ({ ...owner, work: "tracked work" })),
    ...busy.filter(([check]) => check()).map(([, describe]) => ({ ...owner, work: describe?.() ?? "work in flight" })),
    ...children.flatMap(pendingOf),
  ]
}

const controllersIn = (scope: ControllerScope): AnyController[] => Array.from(scopeControllers.get(scope) ?? [])

/** What the controllers of `scope` and their owned children still wait for. */
export function pendingIn(scope: ControllerScope): PendingWork[] {
  return controllersIn(scope).flatMap(pendingOf)
}

function beforeDeadline<R>(work: Promise<R>, deadline: number, onTimeout: () => Error): Promise<R> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(onTimeout())
    }, deadline - Date.now())
  })
  return Promise.race([work, late]).finally(() => {
    clearTimeout(timer)
  })
}

/**
 * Spec: waits for `scope` again until a pass ends with nothing pending and no controller registered or left, so work
 * one controller starts in another while it waits is waited for.
 */
export async function settleScope(scope: ControllerScope, options: SettledOptions = {}): Promise<void> {
  const { timeoutMs } = options
  const deadline = timeoutMs === undefined ? undefined : Date.now() + timeoutMs
  const timeout = () => new SettledTimeoutError(timeoutMs ?? 0, pendingIn(scope))
  const pass = async (): Promise<void> => {
    const before = controllersIn(scope)
    await (deadline === undefined ? scope.settled() : beforeDeadline(scope.settled(), deadline, timeout))
    const after = controllersIn(scope)
    const same = after.length === before.length && after.every((controller, index) => controller === before[index])
    if (same && pendingIn(scope).length === 0) return
    if (deadline !== undefined && Date.now() >= deadline) throw timeout()
    await pass()
  }
  await pass()
}
