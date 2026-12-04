"use client"

import { useEffect, useState, useSyncExternalStore } from "react"

import { subscribeNow } from "../../async/clock.ts"
import { Granularity } from "../../async/constants.ts"
import type { Allowed } from "../../core/refusal.ts"
import { sessionHolds, type SessionHolds } from "../../session/holds.ts"
import {
  createIdleTimeout,
  IdlePhase,
  type IdleSnapshot,
  type IdleTimeout,
  type IdleTimeoutOptions,
} from "../../session/idle-timeout.ts"
import type { SessionEndReason } from "../../session/session-end.ts"

export type IdleTimeoutState = IdleSnapshot & {
  /** What's left of the warning, in whole seconds; 0 outside it. Counts down once a second while it shows. */
  secondsLeft: number
  stay(): Allowed
  end(reason?: SessionEndReason): Promise<void>
  hold(name: string): () => void
  timeout: IdleTimeout
}

const everySecond = (listener: () => void) => subscribeNow(Granularity.second, listener)
const neverTicks = () => () => undefined

function useSecondsLeft(deadline: number | undefined) {
  return useSyncExternalStore(
    deadline === undefined ? neverTicks : everySecond,
    () => (deadline === undefined ? 0 : Math.max(0, Math.ceil((deadline - Date.now()) / 1000))),
    () => 0,
  )
}

function withoutOnIdle({ onIdle: _onIdle, ...options }: IdleTimeoutOptions): IdleTimeoutOptions {
  return options
}

const serverSnapshot: IdleSnapshot = { phase: IdlePhase.active, deadline: undefined, holds: [] }

/**
 * The session's idle timeout while the component is mounted: `useIdleTimeout({ after: 15 * 60_000, onIdle: signOut
 * })`, or a `createIdleTimeout` of yours. The warning's countdown ticks once a second only while it shows; the rest
 * of the time one timer waits for the next change. `NavIdleTimeout` draws the warning.
 */
export function useIdleTimeout(given: IdleTimeoutOptions | IdleTimeout): IdleTimeoutState {
  const [timeout] = useState(() => ("attach" in given ? given : createIdleTimeout(withoutOnIdle(given))))
  const onIdle = "attach" in given ? undefined : given.onIdle
  const snapshot = useSyncExternalStore(timeout.subscribe, timeout.getSnapshot, () => serverSnapshot)
  useEffect(() => timeout.attach(), [timeout])
  useEffect(() => (onIdle ? timeout.onIdle(onIdle) : undefined), [timeout, onIdle])
  const secondsLeft = useSecondsLeft(snapshot.phase === IdlePhase.warning ? snapshot.deadline : undefined)
  return {
    ...snapshot,
    secondsLeft,
    stay: () => timeout.stay(),
    end: (reason) => timeout.end(reason),
    hold: (name) => timeout.hold(name),
    timeout,
  }
}

/**
 * Holds the session under `name` while `active` (default true) and the component is mounted: an upload, an export, a
 * payment. Every idle timeout on the page waits until it's released.
 */
export function useIdleHold(name: string, active = true, holds: SessionHolds = sessionHolds) {
  useEffect(() => (active ? holds.hold(name) : undefined), [name, active, holds])
}
