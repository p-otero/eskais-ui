export const PollStatus = {
  idle: "idle",
  polling: "polling",
  paused: "paused",
  done: "done",
  error: "error",
  cancelled: "cancelled",
} as const
export type PollStatus = (typeof PollStatus)[keyof typeof PollStatus]

/** `lost`: someone else has it, or it expired. `failed`: `start` failed. */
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

/** `error`: it failed and subscribes again. */
export const LiveStatus = { connecting: "connecting", live: "live", error: "error", closed: "closed" } as const
export type LiveStatus = (typeof LiveStatus)[keyof typeof LiveStatus]

/** Changes land on the second or minute boundary. */
export const Granularity = { second: "second", minute: "minute" } as const
export type Granularity = (typeof Granularity)[keyof typeof Granularity]

/** The catalog words them under `work`. */
export const WorkErrorCode = { pollTimedOut: "poll-timed-out" } as const
export type WorkErrorCode = (typeof WorkErrorCode)[keyof typeof WorkErrorCode]
