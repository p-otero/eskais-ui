"use client"

import { useCallback, useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react"

import { createLease, type LeaseContext, type LeaseOptions, type LeaseSnapshot } from "../../async/lease.ts"
import { onWindow } from "../../async/wait.ts"
import type { AppError } from "../../errors/define-errors.ts"
import { useDataLayer } from "../data-layer.tsx"
import { useErrorText } from "./use-action.ts"

export type UseLeaseOptions = LeaseOptions & {
  /** Holds it only while true (a form in edit mode); true by default. */
  enabled?: boolean | undefined
  /** What it locks (an order's id): a new key gives the old lock back and takes the new one. */
  key?: string | number | undefined
}

export type LeaseState = LeaseSnapshot & {
  /** The error as a person reads it, in the `DataLayer`'s language. */
  errorText: string | undefined
  /** Gives it back now: a logout, a "stop editing". */
  release(): void
  /** Takes it again after it was lost or released. */
  acquire(): void
}

/**
 * Holds a server lock while the component shows: a checkout, an edit lock. It's taken once, even under StrictMode's
 * second mount (the unmount's release waits a tick and the remount keeps the lock), kept with `heartbeat` (backing
 * off on a transient failure), and given back on unmount, `pagehide`, a new `key` or the session signing out. A lost
 * lock is the status `lost`, with its error.
 */
export function useLease(options: UseLeaseOptions): LeaseState {
  const { session, errors } = useDataLayer()
  const errorText = useErrorText()
  const [lease] = useState(createLease)
  const snapshot = useSyncExternalStore(lease.subscribe, lease.getSnapshot, lease.getSnapshot)
  const pendingRelease = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const heldKey = useRef<string | number | undefined>(undefined)
  const [again, setAgain] = useState(0)
  const { enabled = true, key, every } = options
  const attempts = options.retry?.attempts
  const delays = options.retry?.delay !== undefined
  const signedOut = session !== undefined && session.user === null
  const start = useEffectEvent((context: LeaseContext) => options.start(context))
  const heartbeat = useEffectEvent((context: LeaseContext) => options.heartbeat(context))
  const end = useEffectEvent((context: LeaseContext & { unloading: boolean }) => options.end(context))
  const delay = useEffectEvent((attempt: number, error: AppError) => options.retry?.delay?.(attempt, error) ?? 0)

  useEffect(() => {
    clearTimeout(pendingRelease.current)
    if (!enabled || signedOut) {
      lease.release()
      return undefined
    }
    if (heldKey.current !== key) lease.release()
    heldKey.current = key
    const calls: LeaseOptions = {
      start: (context) => start(context),
      heartbeat: (context) => heartbeat(context),
      end: (context) => end(context),
      every,
      retry: { attempts, delay: delays ? (attempt, error) => delay(attempt, error) : undefined },
    }
    lease.acquire(calls, { session, errors })
    const restored = onWindow("pageshow", (event) => {
      if (event.persisted) lease.acquire(calls, { session, errors })
    })
    return () => {
      restored()
      pendingRelease.current = setTimeout(() => lease.release(), 0)
    }
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- `again` takes a lost or released lock again
  }, [lease, enabled, signedOut, key, session, errors, every, attempts, delays, again])

  const release = useCallback(() => lease.release(), [lease])
  const acquire = useCallback(() => setAgain((value) => value + 1), [])
  return {
    ...snapshot,
    errorText: snapshot.error ? errorText(snapshot.error) : undefined,
    release,
    acquire,
  }
}
