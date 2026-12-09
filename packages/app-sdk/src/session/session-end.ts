import { isOneOf, isRecord, valuesOf } from "../core/guards.ts"
import { onTabMessage, tabChannel, type TabChannelLike } from "./tab-channel.ts"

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

export type SharedSessionEndOptions = {
  /** Signs this tab out after another tab's session ended and this tab's `onSessionEnd` work settled. */
  onOtherTab: (reason: SessionEndReason) => void
  /** Separates apps on one origin. */
  name?: string
  channel?: TabChannelLike
}

const channelPrefix = "app-sdk-session"
const endReasons = valuesOf(SessionEndReason)
const MessageKind = { ended: "session-ended" } as const
const shared = new Set<TabChannelLike>()

/**
 * While attached, `announceSessionEnd` in another tab of the app runs this tab's `onSessionEnd` work, then
 * `onOtherTab`. The idle timeout shares its own ending.
 */
export function shareSessionEnd(options: SharedSessionEndOptions): () => void {
  const name = options.name === undefined ? channelPrefix : `${channelPrefix}:${options.name}`
  const channel = options.channel ?? tabChannel(name)
  const offMessage = onTabMessage(channel, (message) => {
    if (!isRecord(message) || message.kind !== MessageKind.ended || !isOneOf(endReasons, message.reason)) return
    const reason = message.reason
    void endSession(reason).then(() => options.onOtherTab(reason))
  })
  shared.add(channel)
  return () => {
    shared.delete(channel)
    offMessage()
    if (options.channel === undefined) channel.close()
  }
}

/** Tells the app's other tabs, once this one has signed out, that the session ended. */
export function announceSessionEnd(reason: SessionEndReason): void {
  for (const channel of shared) channel.post({ kind: MessageKind.ended, reason })
}

/**
 * For a session the backend revoked without a failed call (a push, a websocket message): runs every `onSessionEnd`
 * work here, then tells the other tabs. Sign out or open the sign-in page after it.
 */
export async function expireSession(): Promise<void> {
  await endSession(SessionEndReason.expired)
  announceSessionEnd(SessionEndReason.expired)
}
