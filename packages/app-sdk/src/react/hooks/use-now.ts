"use client"

import { useCallback, useSyncExternalStore } from "react"

import { cooldownAt, epochOf, nowOf, subscribeNow, type Cooldown } from "../../async/clock.ts"
import { Granularity } from "../../async/constants.ts"

const unknownTime = () => undefined
const noSubscription = () => () => {}

/**
 * Floored to `granularity`, from one timer per granularity that every component shares. `undefined` on the server
 * and while hydrating.
 */
export function useNow(granularity: Granularity = Granularity.second): number | undefined {
  const subscribe = useCallback((listener: () => void) => subscribeNow(granularity, listener), [granularity])
  return useSyncExternalStore(subscribe, () => nowOf(granularity), unknownTime)
}

const toSecond = (epoch: number | undefined) => (epoch === undefined ? undefined : Math.ceil(epoch / 1000) * 1000)

/**
 * Ticks each second on the shared clock until ready, then stops. Ready at the first whole second at or after
 * `nextAvailableAt`.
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
