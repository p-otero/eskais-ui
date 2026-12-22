import { Concurrency } from "../core/constants.ts"
import { callerKey } from "../session/caller-key.ts"
import type { Session } from "../session/session.ts"

type Flight = { controller: AbortController; done: Promise<unknown> }

/** One action's runs in flight, by caller. */
export type CallerRuns = {
  call: <R>(
    session: Session | undefined,
    given: AbortSignal | undefined,
    work: (signal: AbortSignal) => Promise<R>,
  ) => Promise<R>
  running: (context?: { session?: Session | undefined }) => boolean
}

/**
 * One action's runs in flight, each caller's apart (`callerKey`): `switch` aborts the caller's own earlier run and
 * `queue` waits for it, never another person's.
 */
export function callerRuns(concurrency: Concurrency | undefined): CallerRuns {
  const inFlight = new Map<string, Flight>()
  const tails = new Map<string, Promise<unknown>>()

  function start<R>(caller: string, given: AbortSignal | undefined, work: (signal: AbortSignal) => Promise<R>) {
    const controller = new AbortController()
    const done = work(given ? AbortSignal.any([given, controller.signal]) : controller.signal)
    const entry = { controller, done }
    inFlight.set(caller, entry)
    const clear = () => {
      if (inFlight.get(caller) === entry) inFlight.delete(caller)
    }
    done.then(clear, clear)
    return done
  }

  return {
    call<R>(session: Session | undefined, given: AbortSignal | undefined, work: (signal: AbortSignal) => Promise<R>) {
      const caller = callerKey(session)
      if (concurrency === Concurrency.switch) inFlight.get(caller)?.controller.abort()
      if (concurrency !== Concurrency.queue) return start(caller, given, work)
      const next = (tails.get(caller) ?? Promise.resolve()).then(
        () => start(caller, given, work),
        () => start(caller, given, work),
      )
      const settled = next.catch(() => undefined)
      tails.set(caller, settled)
      void settled.then(() => {
        if (tails.get(caller) === settled) tails.delete(caller)
      })
      return next
    },
    running: ({ session }: { session?: Session | undefined } = {}) =>
      session === undefined ? inFlight.size > 0 : inFlight.has(callerKey(session)),
  }
}
