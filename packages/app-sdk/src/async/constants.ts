/** Where a `usePollUntil` is: not started, reading, waiting for the tab to show, done, failed or cancelled. */
export const PollStatus = {
  idle: "idle",
  polling: "polling",
  paused: "paused",
  done: "done",
  error: "error",
  cancelled: "cancelled",
} as const
export type PollStatus = (typeof PollStatus)[keyof typeof PollStatus]

/**
 * Where a `useLease` is: asking for the lock, holding it, renewing it after a failed heartbeat, lost (someone else has
 * it, or it expired), released, or never got (`start` failed).
 */
export const LeaseStatus = {
  idle: "idle",
  acquiring: "acquiring",
  held: "held",
  renewing: "renewing",
  lost: "lost",
  released: "released",
  failed: "failed",
} as const
export type LeaseStatus = (typeof LeaseStatus)[keyof typeof LeaseStatus]

/** Where a `defineLive` subscription is: connecting, delivering changes, failed (and subscribing again), or closed. */
export const LiveStatus = { connecting: "connecting", live: "live", error: "error", closed: "closed" } as const
export type LiveStatus = (typeof LiveStatus)[keyof typeof LiveStatus]

/** How often `useNow` changes: once a second or once a minute, on the boundary. */
export const Granularity = { second: "second", minute: "minute" } as const
export type Granularity = (typeof Granularity)[keyof typeof Granularity]

/** The `code` of the errors background work raises itself, which the catalog words under `work`. */
export const WorkErrorCode = { pollTimedOut: "poll-timed-out" } as const
export type WorkErrorCode = (typeof WorkErrorCode)[keyof typeof WorkErrorCode]
