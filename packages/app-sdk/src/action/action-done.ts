import type { Action, AnyAction } from "./action.ts"
import { assumeType } from "../core/assume.ts"
import type { AppError } from "../errors/define-errors.ts"

/** What a list of actions holds: an action, or an entry that carries one with its own form parts. */
export type ActionEntryLike = AnyAction | { readonly action: AnyAction }

type EntryAction<E> = E extends { readonly action: infer A } ? A : E

// oxlint-disable-next-line typescript/no-explicit-any -- the result, whatever the row, input and errors
type ResultOfAction<A> = A extends Action<any, any, infer R, any> ? R : unknown

type DoneOf<E> = E extends unknown
  ? { readonly action: EntryAction<E>; readonly id: string; readonly result: ResultOfAction<EntryAction<E>> }
  : never

/** What a list's `onSuccess` gets: the action that ran, its `id` and its result. `is(markPaid)` narrows `result`. */
export type ActionDone<E> = DoneOf<E> & {
  is<A extends EntryAction<E>>(action: A): this is { readonly action: A; readonly result: ResultOfAction<A> }
}

/** The `onSuccess` of `action`'s run in a list of `E`. */
export function doneOf<E extends ActionEntryLike>(action: AnyAction, result: unknown): ActionDone<E> {
  // Workaround: one path runs every action of the list, which erases which one ran; `action` says it at run time.
  return assumeType<ActionDone<E>>({ action, id: action.id, result, is: (other: unknown) => other === action })
}

/** What a list's `onError` gets: the action that failed, its `id` and the error, classified. */
export type ActionErrorEvent<E = AnyAction> = {
  readonly action: EntryAction<E>
  readonly id: string
  readonly error: AppError
}

/** The `onError` of `action`'s failed run. */
export function errorEventOf<E extends ActionEntryLike>(action: AnyAction, error: AppError): ActionErrorEvent<E> {
  // Workaround: one path runs every action of the list, which erases which one failed; `action` says it at run time.
  return assumeType<ActionErrorEvent<E>>({ action, id: action.id, error })
}
