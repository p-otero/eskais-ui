import { assumeType } from "../core/assume.ts"
import type { Refused } from "../core/decision.ts"
import type { AppError } from "../errors/define-errors.ts"
import { isRecord } from "../core/guards.ts"
import { isMessageRef } from "../i18n/locale.ts"

/**
 * Why a run didn't give a value, besides the keys of the action's own `error`: `denied` by a check or a 403 (its `decision`,
 * `needs-approval` for an agent's step its person hasn't confirmed), `pending` when the backend took it to decide later (a 202),
 * `unreadable` when it did it and its answer isn't what `returns` says (never sent again; the rows are read again),
 * `invalid` input (its `fields`, worded by form path), `unexpected` for anything the action doesn't declare.
 */
export const ActionFailure = {
  denied: "denied",
  pending: "pending",
  unreadable: "unreadable",
  invalid: "invalid",
  unexpected: "unexpected",
} as const
export type ActionFailure = (typeof ActionFailure)[keyof typeof ActionFailure]

type Failed<Reason> = {
  readonly ok: false
  readonly reason: Reason
  /** The sentence for a person, in the app's language: the one `errorText` shows. */
  readonly message: string
  readonly error: AppError
}

/** A run that gave no value, by `reason`: a `switch` over it covers the keys of the action's own `error` too. */
export type ActionFailed<E extends string | number = never> =
  | (Failed<typeof ActionFailure.denied> & { readonly decision: Refused })
  | Failed<typeof ActionFailure.pending>
  | Failed<typeof ActionFailure.unreadable>
  | (Failed<typeof ActionFailure.invalid> & { readonly fields: Readonly<Record<string, string>> })
  | Failed<typeof ActionFailure.unexpected>
  | ([E] extends [never] ? never : Failed<E>)

/** What `run` resolves with, never rejecting: `{ ok: true, value }`, or why not with its sentence. */
export type ActionResult<R, E extends string | number = never> =
  | { readonly ok: true; readonly value: R }
  | ActionFailed<E>

const failureReasons = new Set<string>(Object.values(ActionFailure))

/** The keys of its `error`, each its own value: the `reason`s `run` may resolve with beside `ActionFailure`. */
export function errorKeysOf<E extends string | number>(id: string, error: unknown): { readonly [K in E]: K } {
  const keys = isRecord(error) && !isMessageRef(error) ? Object.keys(error) : []
  const taken = keys.find((key) => failureReasons.has(key))
  if (taken !== undefined)
    throw new TypeError(`${id}'s error "${taken}" is one of run's own reasons; name it otherwise.`)
  const own = keys.map((key) => (/^\d+$/u.test(key) ? Number(key) : key))
  // Workaround: an object built from the keys of `error` has those keys, which `Object.fromEntries` can't say.
  return assumeType<{ readonly [K in E]: K }>(Object.fromEntries(own.map((key) => [key, key])))
}
