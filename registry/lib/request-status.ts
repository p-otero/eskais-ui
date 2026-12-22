import type { AsyncOptionsStatus } from "@ui-sdk/react/async-options"

/** Where a request for data stands: still waiting, failed, or answered. */
export const RequestStatus = {
  pending: "pending",
  error: "error",
  success: "success",
} as const
export type RequestStatus = (typeof RequestStatus)[keyof typeof RequestStatus]

/** Where options that load in the background stand, in UI SDK's words: nothing asked yet, loading, or failed. */
export const OptionsStatus = {
  idle: "idle",
  loading: "loading",
  error: "error",
} as const satisfies Record<string, AsyncOptionsStatus>
export type OptionsStatus = (typeof OptionsStatus)[keyof typeof OptionsStatus]
