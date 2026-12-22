export const Settlement = { pending: "pending", resolved: "resolved", rejected: "rejected" } as const
export type Settlement = (typeof Settlement)[keyof typeof Settlement]

/** Follows a promise without awaiting it: its state, and the value or error it settled with. */
export function track<T>(promise: Promise<T>) {
  const outcome: { state: Settlement; value?: T; error?: unknown } = { state: Settlement.pending }
  promise.then(
    (value) => {
      outcome.state = Settlement.resolved
      outcome.value = value
    },
    (error: unknown) => {
      outcome.state = Settlement.rejected
      outcome.error = error
    },
  )
  return outcome
}
