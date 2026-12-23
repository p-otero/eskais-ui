import { SessionStatus } from "../core/constants.ts"
import type { Session } from "./session.ts"

const waiting = new WeakMap<Session, PromiseWithResolvers<void>>()

/**
 * Holds a read while its session waits for `me()`: the `DataLayer` drops it and reads again as the person once `me()`
 * answers, so the server is asked once, by whoever it is. Ends at once for any other session.
 */
export async function untilKnown(session: Session | undefined, signal: AbortSignal | undefined): Promise<void> {
  if (session?.status !== SessionStatus.loading) return
  signal?.throwIfAborted()
  let gate = waiting.get(session)
  if (gate === undefined) {
    gate = Promise.withResolvers<void>()
    waiting.set(session, gate)
  }
  const { promise } = gate
  await new Promise<void>((done) => {
    signal?.addEventListener(
      "abort",
      () => {
        done()
      },
      { once: true },
    )
    void promise.then(done)
  })
  signal?.throwIfAborted()
}

/** Lets the reads `session` held go on: the `DataLayer` has a newer session, and has dropped what that one reads again. */
export function settleKnown(session: Session | undefined) {
  if (session === undefined) return
  waiting.get(session)?.resolve()
  waiting.delete(session)
}

/** `read`, once `session` knows who it is: for a read that doesn't go through the errors policy. */
export async function whenKnown<R>(
  session: Session | undefined,
  signal: AbortSignal | undefined,
  read: () => Promise<R>,
): Promise<R> {
  await untilKnown(session, signal)
  return read()
}
