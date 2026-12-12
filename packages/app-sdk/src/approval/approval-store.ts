import type { ActionPreview, ActionTarget } from "../action/action.ts"
import type { CallContext } from "../core/contracts.ts"
import { isString } from "../core/guards.ts"
import type { Actor } from "../session/actor.ts"
import { ApprovalStatus } from "./approval-refusal.ts"

export type ApprovalOutcome =
  | { readonly ok: true; readonly result?: unknown }
  | { readonly ok: false; readonly message: string }

/** One call that waits for, or had, a person's decision. JSON, so a store can keep it anywhere. */
export type Approval = {
  readonly id: string
  /** The same for the same call by the same actors: a repeated call finds its approval instead of asking again. */
  readonly key: string
  /** The action's id, or `<resource>.<operation>` for a resource's own write. */
  readonly action: string
  /** What it does, in words: the action's label for its target. */
  readonly label: string
  readonly resource?: string | undefined
  /** A `ResourceAction`, for a resource's own write. */
  readonly operation?: string | undefined
  /** The ids of the rows it runs on. */
  readonly ids: readonly string[]
  readonly target: ActionTarget<unknown>
  readonly input?: unknown
  readonly preview?: ActionPreview | undefined
  /** Why it needs a person: the rule's `reason`. */
  readonly reason?: string | undefined
  /** Who asked, agent first, then whom it acts for. */
  readonly requestedBy: readonly Actor[]
  readonly tenant?: string | undefined
  readonly status: ApprovalStatus
  readonly requestedAt: number
  readonly expiresAt: number
  readonly decidedBy?: readonly Actor[] | undefined
  readonly decidedAt?: number | undefined
  readonly note?: string | undefined
  readonly outcome?: ApprovalOutcome | undefined
  /** The requester was told how it ended: its next identical call asks again. */
  readonly delivered?: boolean | undefined
}

export type ApprovalQuery = {
  status?: ApprovalStatus | readonly ApprovalStatus[] | undefined
  /** Only this tenant's; every tenant's when left out. */
  tenant?: string | undefined
}

/**
 * Where approvals live: `memoryApprovalStore()`, or a table of your own. `transition` writes only while the stored
 * approval still has status `from`, so two people approving at once run the call once.
 */
export type ApprovalStore = {
  add(approval: Approval, context: CallContext): Promise<void>
  get(id: string, context: CallContext): Promise<Approval | undefined>
  /** The newest approval with this `key`. */
  find(key: string, context: CallContext): Promise<Approval | undefined>
  /** Newest first. */
  list(query: ApprovalQuery, context: CallContext): Promise<readonly Approval[]>
  /** Resolves whether it wrote `next`: `false` when the stored status wasn't `from` any more. */
  transition(id: string, from: ApprovalStatus, next: Approval, context: CallContext): Promise<boolean>
  subscribe?: ((listener: () => void) => () => void) | undefined
}

export const statusesOf = (status: ApprovalQuery["status"]): readonly ApprovalStatus[] | undefined =>
  status === undefined ? undefined : isString(status) ? [status] : status

/** Keeps approvals in memory: for tests, a demo, or one server process. */
export function memoryApprovalStore(initial: readonly Approval[] = []): ApprovalStore {
  let rows: readonly Approval[] = [...initial]
  const listeners = new Set<() => void>()
  const notify = () => {
    for (const listener of listeners) listener()
  }
  return {
    add: (approval) => {
      rows = [approval, ...rows]
      notify()
      return Promise.resolve()
    },
    get: (id) => Promise.resolve(rows.find((row) => row.id === id)),
    find: (key) => Promise.resolve(rows.find((row) => row.key === key)),
    list: (query) => {
      const statuses = statusesOf(query.status)
      return Promise.resolve(
        rows.filter(
          (row) =>
            (statuses === undefined || statuses.includes(row.status)) &&
            (query.tenant === undefined || row.tenant === query.tenant),
        ),
      )
    },
    transition: (id, from, next) => {
      const at = rows.findIndex((row) => row.id === id)
      if (at < 0 || rows[at]!.status !== from) return Promise.resolve(false)
      rows = rows.with(at, next)
      notify()
      return Promise.resolve(true)
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

/** A call as `defineApproval` gates it, before it becomes an `Approval`. */
export type ApprovalCall = {
  readonly action: string
  readonly label: string
  readonly resource?: string | undefined
  readonly operation?: string | undefined
  readonly ids: readonly string[]
  readonly target: ActionTarget<unknown>
  readonly input?: unknown
  readonly preview?: (() => Promise<ActionPreview>) | undefined
}
