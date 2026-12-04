/** Why the session is ending: the idle timeout ran out, the person signed out, or the auth library expired it. */
export const SessionEndReason = { idle: "idle", logout: "logout", expired: "expired" } as const
export type SessionEndReason = (typeof SessionEndReason)[keyof typeof SessionEndReason]

export type SessionEnding = {
  readonly reason: SessionEndReason
  /** Delays the sign-out until `work` settles: a draft written to storage, an upload's last request. */
  waitUntil(work: Promise<unknown>): void
}

export type SessionEndListener = (ending: SessionEnding) => void

const listeners = new Set<SessionEndListener>()

/**
 * Listens for the session ending, before the app signs out: drafts flush, caches clear. A listener may call
 * `ending.waitUntil(promise)`; `endSession` waits for them. Returns the cleanup.
 */
export function onSessionEnd(listener: SessionEndListener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/**
 * Tells every `onSessionEnd` listener the session is ending and resolves once their `waitUntil` work settles (a
 * failure doesn't stop the sign-out). Call it before signing out; the idle timeout calls it before `onIdle`.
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
