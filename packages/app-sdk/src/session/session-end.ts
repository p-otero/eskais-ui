export const SessionEndReason = { idle: "idle", logout: "logout", expired: "expired" } as const
export type SessionEndReason = (typeof SessionEndReason)[keyof typeof SessionEndReason]

export type SessionEnding = {
  readonly reason: SessionEndReason
  /** Delays the sign-out until `work` settles. */
  waitUntil(work: Promise<unknown>): void
}

export type SessionEndListener = (ending: SessionEnding) => void

const listeners = new Set<SessionEndListener>()

/** Runs before the app signs out; `endSession` waits for the work given to `ending.waitUntil`. */
export function onSessionEnd(listener: SessionEndListener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/**
 * Resolves once every `onSessionEnd` listener's `waitUntil` work settles; a failure doesn't reject. Call it before
 * signing out; the idle timeout calls it before `onIdle`.
 */
export async function endSession(reason: SessionEndReason = SessionEndReason.logout): Promise<void> {
  const pending: Promise<unknown>[] = []
  const ending: SessionEnding = { reason, waitUntil: (work) => void pending.push(work) }
  for (const listener of listeners) {
    try {
      listener(ending)
    } catch (error) {
      pending.push(Promise.reject(error instanceof Error ? error : new Error(String(error))))
    }
  }
  await Promise.allSettled(pending)
}
