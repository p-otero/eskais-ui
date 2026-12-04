import { isString } from "../core/guards.ts"
import { Granularity } from "./constants.ts"

const periods: Readonly<Record<Granularity, number>> = { [Granularity.second]: 1000, [Granularity.minute]: 60_000 }

type Ticker = { listeners: Set<() => void>; timer: ReturnType<typeof setTimeout> | undefined }

const tickers = new Map<Granularity, Ticker>()

/** The current time, floored to `granularity`: the same number until the next second or minute begins. */
export function nowOf(granularity: Granularity): number {
  const period = periods[granularity]
  return Math.floor(Date.now() / period) * period
}

function schedule(granularity: Granularity, ticker: Ticker) {
  const period = periods[granularity]
  // Perf: one timer per granularity for the whole page, set to the next boundary each time, so a countdown in each of
  // 200 rows shares it and none drifts.
  ticker.timer = setTimeout(
    () => {
      for (const listener of ticker.listeners) listener()
      if (ticker.listeners.size > 0) schedule(granularity, ticker)
      else ticker.timer = undefined
    },
    period - (Date.now() % period),
  )
}

/**
 * Calls `listener` at each boundary of `granularity` while subscribed. Every subscriber of a granularity shares one
 * timer, which stops with the last.
 */
export function subscribeNow(granularity: Granularity, listener: () => void): () => void {
  let ticker = tickers.get(granularity)
  if (!ticker) {
    ticker = { listeners: new Set(), timer: undefined }
    tickers.set(granularity, ticker)
  }
  const shared = ticker
  shared.listeners.add(listener)
  if (shared.timer === undefined) schedule(granularity, shared)
  let subscribed = true
  return () => {
    if (!subscribed) return
    subscribed = false
    shared.listeners.delete(listener)
    if (shared.listeners.size > 0) return
    clearTimeout(shared.timer)
    shared.timer = undefined
  }
}

/** How many timers the shared clock runs now: one per granularity in use. */
export function runningTickers(): number {
  return [...tickers.values()].filter((ticker) => ticker.timer !== undefined).length
}

/** When a time is given as a `Date`, an epoch in ms or an ISO string, its epoch; `undefined` otherwise. */
export function epochOf(value: number | Date | string | undefined | null): number | undefined {
  if (value === undefined || value === null) return undefined
  const time = value instanceof Date ? value.getTime() : isString(value) ? Date.parse(value) : value
  return Number.isFinite(time) ? time : undefined
}

export type Cooldown = {
  /** Whether it may run now. Before the clock is known (a server render, hydration) only when nothing waits. */
  ready: boolean
  /** How long until it may, in ms: 0 when ready, `undefined` before the clock is known. */
  remainingMs: number | undefined
}

export function cooldownAt(nextAvailableAt: number | undefined, now: number | undefined): Cooldown {
  if (nextAvailableAt === undefined) return { ready: true, remainingMs: 0 }
  if (now === undefined) return { ready: false, remainingMs: undefined }
  const remainingMs = Math.max(0, nextAvailableAt - now)
  return { ready: remainingMs === 0, remainingMs }
}
