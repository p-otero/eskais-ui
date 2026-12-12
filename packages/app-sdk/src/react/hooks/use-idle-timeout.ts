"use client"

import { useEffect, useState, useSyncExternalStore } from "react"

import { nowOf, subscribeNow } from "../../async/clock.ts"
import { Granularity } from "../../async/constants.ts"
import { isBoolean } from "../../core/guards.ts"
import type { Allowed } from "../../core/refusal.ts"
import { sessionHolds, type SessionHolds } from "../../session/holds.ts"
import {
  createIdleTimeout,
  IdleStatus,
  isIdleTimeout,
  type IdleSnapshot,
  type IdleTimeout,
  type IdleTimeoutOptions,
} from "../../session/idle-timeout.ts"
import type { SessionEndReason } from "../../session/session-end.ts"

export type IdleTimeoutState = IdleSnapshot & {
  /** Whole seconds left of the warning; 0 outside it. */
  secondsLeft: number
  stay(): Allowed
  end(reason?: SessionEndReason): Promise<void>
  hold(name: string): () => void
  timeout: IdleTimeout
}

const nextWholeSecond = (time: number) => Math.ceil(time / 1000) * 1000
const everySecond = (listener: () => void) => subscribeNow(Granularity.second, listener)
const neverTicks = () => () => undefined

function useSecondsLeft(deadline: number | undefined) {
  return useSyncExternalStore(
    deadline === undefined ? neverTicks : everySecond,
    () => (deadline === undefined ? 0 : Math.max(0, (nextWholeSecond(deadline) - nowOf(Granularity.second)) / 1000)),
    () => 0,
  )
}

function withoutOnIdle({ onIdle: _onIdle, ...options }: IdleTimeoutOptions): IdleTimeoutOptions {
  return options
}

const serverSnapshot: IdleSnapshot = {
  status: IdleStatus.active,
  phase: IdleStatus.active,
  deadline: undefined,
  holds: [],
}

/**
 * Ticks once a second, on the shared clock, only while the warning shows. Takes the options, or a `createIdleTimeout`
 * result, which it uses as given.
 */
export function useIdleTimeout(given: IdleTimeoutOptions | IdleTimeout): IdleTimeoutState {
  const [timeout] = useState(() => (isIdleTimeout(given) ? given : createIdleTimeout(withoutOnIdle(given))))
  const onIdle = isIdleTimeout(given) ? undefined : given.onIdle
  const snapshot = useSyncExternalStore(timeout.subscribe, timeout.getSnapshot, () => serverSnapshot)
  useEffect(() => timeout.attach(), [timeout])
  useEffect(() => (onIdle ? timeout.onIdle(onIdle) : undefined), [timeout, onIdle])
  const secondsLeft = useSecondsLeft(snapshot.status === IdleStatus.warning ? snapshot.deadline : undefined)
  return {
    ...snapshot,
    secondsLeft,
    stay: () => timeout.stay(),
    end: (reason) => timeout.end(reason),
    hold: (name) => timeout.hold(name),
    timeout,
  }
}

export type UseIdleHoldOptions = {
  /** Default true. */
  enabled?: boolean
  /** Default the app's shared holds. */
  holds?: SessionHolds
}

/** Holds the session under `name` while enabled and mounted; every idle timeout waits for it. */
export function useIdleHold(name: string, options?: UseIdleHoldOptions): void
/** @deprecated Pass `{ enabled, holds }`. */
export function useIdleHold(name: string, active: boolean, holds?: SessionHolds): void
export function useIdleHold(
  name: string,
  options: UseIdleHoldOptions | boolean = {},
  legacyHolds?: SessionHolds,
): void {
  const active = isBoolean(options) ? options : (options.enabled ?? true)
  const holds = (isBoolean(options) ? legacyHolds : options.holds) ?? sessionHolds
  useEffect(() => (active ? holds.hold(name) : undefined), [name, active, holds])
}
