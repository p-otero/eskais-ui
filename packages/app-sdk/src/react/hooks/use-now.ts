"use client"

import { useCallback, useSyncExternalStore } from "react"

import { cooldownAt, epochOf, nowOf, subscribeNow, type Cooldown } from "../../async/clock.ts"
import { Granularity } from "../../async/constants.ts"

const unknownTime = () => undefined
const noSubscription = () => () => {}

/**
 * The time, floored to `granularity`, from one timer per granularity that every component shares: 200 rows with a
 * countdown don't start 200 intervals. `undefined` on the server and while hydrating, so both renders agree.
 */
export function useNow(granularity: Granularity = Granularity.second): number | undefined {
  const subscribe = useCallback((listener: () => void) => subscribeNow(granularity, listener), [granularity])
  return useSyncExternalStore(subscribe, () => nowOf(granularity), unknownTime)
}

const toSecond = (epoch: number | undefined) => (epoch === undefined ? undefined : Math.ceil(epoch / 1000) * 1000)

/**
 * Whether something can run again (a "resend code" button, a rate-limited call) and how long until it can, ticking
 * each second on the shared clock until it's ready, then not at all. Takes an epoch in ms, a `Date` or an ISO
 * string: an error's `retryAt` (from `Retry-After`) or a time the server gave. It counts whole seconds: it's ready at
 * the first second boundary at or after that time, never before.
 */
export function useCooldown(nextAvailableAt: number | Date | string | undefined): Cooldown {
  const at = toSecond(epochOf(nextAvailableAt))
  const subscribe = useCallback(
    (listener: () => void) => {
      if (at === undefined) return () => {}
      const stop = subscribeNow(Granularity.second, () => {
        if (nowOf(Granularity.second) >= at) stop()
        listener()
      })
      return stop
    },
    [at],
  )
  const now = useSyncExternalStore(
    at === undefined ? noSubscription : subscribe,
    () => (at === undefined ? undefined : Math.min(nowOf(Granularity.second), at)),
    unknownTime,
  )
  return cooldownAt(at, now)
}
