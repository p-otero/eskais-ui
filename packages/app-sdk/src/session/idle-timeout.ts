import { ownText } from "../i18n/current-locale.ts"
import { refusalsEn } from "../i18n/catalog-en-parts.ts"
import { ValueType } from "../core/constants.ts"
import type { AttachContext } from "../core/contracts.ts"
import { isNumber, isOneOf, isRecord, isString, valuesOf } from "../core/guards.ts"
import { allowedDecision, type Decision, deniedDecision } from "../core/decision.ts"
import { sessionHolds, type SessionHolds } from "./holds.ts"
import { endSession, SessionEndReason } from "./session-end.ts"
import { branded, InstanceKind, isKind } from "../core/brand.ts"
import { tabChannel, type TabChannel } from "./tab-channel.ts"

const english = { refusals: refusalsEn }

export const IdleStatus = { active: "active", warning: "warning", idle: "idle" } as const
export type IdleStatus = (typeof IdleStatus)[keyof typeof IdleStatus]

const MessageKind = { activity: "activity", idle: "idle" } as const

export type IdleTimeoutOptions = {
  /** In ms. */
  after: number
  /** In ms. Default a minute, never more than `after`. */
  warnFor?: number
  /** Activity and the end are shared between tabs. Default true; a string names the channel. */
  crossTab?: boolean | string
  /** Runs after the `onSessionEnd` listeners settle, in every tab that ends. */
  onIdle?: () => void | Promise<void>
  /** Default `sessionHolds`. */
  holds?: SessionHolds
  /** Default pointer, key, wheel, touch and scroll. */
  events?: readonly string[]
  now?: () => number
  channel?: TabChannel
}

export type IdleSnapshot = {
  readonly status: IdleStatus
  /** When the session ends, in ms since the epoch, while the warning shows. */
  readonly deadline: number | undefined
  /** While anything holds it, it never times out. */
  readonly holds: readonly string[]
}

export type IdleTimeout = {
  readonly options: IdleTimeoutOptions
  getSnapshot(): IdleSnapshot
  subscribe(listener: () => void): () => void
  /** Counts as activity, unless the warning is showing: then only `stay` keeps the session. */
  activity(): void
  /** In every tab. Refused once the session has ended. */
  stay(): Decision
  /** As running out would. */
  end(reason?: SessionEndReason): Promise<void>
  /** Runs after `onIdle`. Returns the cleanup. */
  onIdle(listener: () => void | Promise<void>): () => void
  hold(name: string): () => void
  /** Listens for activity on `target` (default the page's window). Browser only. Returns the detach. */
  attach(context?: AttachContext): () => void
}

const defaultEvents = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart", "scroll"] as const
const activityThrottle = 1000
const defaultWarning = 60_000
const channelPrefix = "app-sdk-idle"
const endReasons = valuesOf(SessionEndReason)

function channelName(crossTab: IdleTimeoutOptions["crossTab"]) {
  return isString(crossTab) ? `${channelPrefix}:${crossTab}` : channelPrefix
}

/** Ending awaits `endSession("idle")`, then `onIdle`. */
/** A `createIdleTimeout` result, told from its options by how it was made. */
export const isIdleTimeout = (value: IdleTimeoutOptions | IdleTimeout): value is IdleTimeout =>
  isKind(value, InstanceKind.idleTimeout)

export function createIdleTimeout(options: IdleTimeoutOptions): IdleTimeout {
  const now = options.now ?? Date.now
  const holds = options.holds ?? sessionHolds
  const after = Math.max(0, options.after)
  const warnFor = Math.min(after, Math.max(0, options.warnFor ?? defaultWarning))
  const keepAliveEvery = Math.max(activityThrottle, (after - warnFor) / 2)
  let lastActive = now()
  let lastPosted = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let channel: TabChannel | undefined
  let snapshot: IdleSnapshot = {
    status: IdleStatus.active,
    deadline: undefined,
    holds: holds.getSnapshot(),
  }
  const listeners = new Set<() => void>()
  const idleListeners = new Set<() => void | Promise<void>>()

  const write = (next: Partial<IdleSnapshot>) => {
    const merged = { ...snapshot, ...next }
    if (merged.status === snapshot.status && merged.deadline === snapshot.deadline && merged.holds === snapshot.holds)
      return
    snapshot = merged
    for (const listener of listeners) listener()
  }

  const post = (message: { kind: string; at?: number; reason?: SessionEndReason }) => {
    if (options.crossTab === false) return
    channel?.post(message)
  }

  const touch = (at: number) => {
    lastActive = Math.max(lastActive, at)
    if (at - lastPosted < activityThrottle) return
    lastPosted = at
    post({ kind: MessageKind.activity, at })
  }

  const clear = () => {
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
  }

  const wakeAt = (at: number) => {
    clear()
    timer = setTimeout(schedule, Math.max(0, at - now()))
  }

  async function finish(reason: SessionEndReason, broadcast: boolean) {
    if (snapshot.status === IdleStatus.idle) return
    clear()
    write({ status: IdleStatus.idle, deadline: undefined })
    if (broadcast) post({ kind: MessageKind.idle, reason })
    await endSession(reason)
    await options.onIdle?.()
    await Promise.all(Array.from(idleListeners, async (listener) => listener()))
  }

  function schedule() {
    if (snapshot.status === IdleStatus.idle) return
    const at = now()
    if (holds.getSnapshot().length > 0) {
      touch(at)
      write({ status: IdleStatus.active, deadline: undefined })
      wakeAt(at + keepAliveEvery)
      return
    }
    const idleAt = lastActive + after
    const warnAt = idleAt - warnFor
    if (at >= idleAt) {
      void finish(SessionEndReason.idle, true)
      return
    }
    if (at >= warnAt) {
      write({ status: IdleStatus.warning, deadline: idleAt })
      wakeAt(idleAt)
      return
    }
    write({ status: IdleStatus.active, deadline: undefined })
    wakeAt(warnAt)
  }

  const onMessage = (message: unknown) => {
    if (!isRecord(message) || snapshot.status === IdleStatus.idle) return
    if (message.kind === MessageKind.idle) {
      void finish(isOneOf(endReasons, message.reason) ? message.reason : SessionEndReason.idle, false)
      return
    }
    if (message.kind !== MessageKind.activity || !isNumber(message.at)) return
    lastActive = Math.max(lastActive, message.at)
    if (timer !== undefined) schedule()
  }

  const onHolds = () => {
    write({ holds: holds.getSnapshot() })
    if (holds.getSnapshot().length === 0) touch(now())
    if (timer !== undefined) schedule()
  }

  const activity = () => {
    if (snapshot.status !== IdleStatus.active) return
    const at = now()
    if (at - lastActive < activityThrottle) return
    touch(at)
  }

  return branded(
    {
      options,
      getSnapshot: () => snapshot,
      subscribe(listener) {
        listeners.add(listener)
        return () => {
          listeners.delete(listener)
        }
      },
      activity,
      stay() {
        if (snapshot.status === IdleStatus.idle) return deniedDecision(ownText(english, "refusals.sessionEnded"))
        lastPosted = 0
        touch(now())
        schedule()
        return allowedDecision()
      },
      end: (reason = SessionEndReason.logout) => finish(reason, true),
      onIdle(listener) {
        idleListeners.add(listener)
        return () => {
          idleListeners.delete(listener)
        }
      },
      hold: (name) => holds.hold(name),
      attach({ target }: AttachContext = {}) {
        const events = options.events ?? defaultEvents
        const on = target ?? (typeof window === ValueType.undefined ? undefined : window)
        const onVisible = () => {
          if (timer !== undefined) schedule()
        }
        for (const event of events) on?.addEventListener(event, activity, { passive: true, capture: true })
        const page = typeof document === ValueType.undefined ? undefined : document
        page?.addEventListener("visibilitychange", onVisible)
        channel =
          options.crossTab === false ? undefined : (options.channel ?? tabChannel(channelName(options.crossTab)))
        const offChannel = channel?.onMessage(onMessage)
        const offHolds = holds.subscribe(onHolds)
        write({ status: IdleStatus.active, deadline: undefined, holds: holds.getSnapshot() })
        lastActive = now()
        lastPosted = 0
        touch(lastActive)
        schedule()
        return () => {
          clear()
          for (const event of events) on?.removeEventListener(event, activity, { capture: true })
          page?.removeEventListener("visibilitychange", onVisible)
          offChannel?.()
          offHolds()
          if (!options.channel) channel?.close()
          channel = undefined
        }
      },
    },
    InstanceKind.idleTimeout,
  )
}
