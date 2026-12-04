import { ValueType } from "../core/constants.ts"
import { isNumber, isOneOf, isRecord, isString, valuesOf } from "../core/guards.ts"
import { refuse, type Allowed } from "../core/refusal.ts"
import { sessionHolds, type SessionHolds } from "./holds.ts"
import { endSession, SessionEndReason } from "./session-end.ts"
import { tabChannel, type TabChannel } from "./tab-channel.ts"

/** Where an idle timeout is: counting down unseen, warning with a countdown, or ended. */
export const IdlePhase = { active: "active", warning: "warning", idle: "idle" } as const
export type IdlePhase = (typeof IdlePhase)[keyof typeof IdlePhase]

const MessageKind = { activity: "activity", idle: "idle" } as const

export type IdleTimeoutOptions = {
  /** How long without activity before the session ends, in ms. */
  after: number
  /** How long the warning shows before that, in ms. Default a minute, never more than `after`. */
  warnFor?: number
  /**
   * Activity in any of the app's tabs counts in all of them, and one tab timing out ends every tab. Default true; a
   * string names the channel, for two apps on one origin.
   */
  crossTab?: boolean | string
  /** Signs out, after the `onSessionEnd` listeners (drafts flushing) settle. Runs in every tab that ends. */
  onIdle?: () => void | Promise<void>
  /** Default `sessionHolds`, which `useIdleHold` and `timeout.hold` add to. */
  holds?: SessionHolds
  /** The events that count as activity. Default pointer, key, wheel, touch and scroll. */
  events?: readonly string[]
  /** For tests: the clock and the channel. */
  now?: () => number
  channel?: TabChannel
}

export type IdleSnapshot = {
  readonly phase: IdlePhase
  /** When the session ends, in ms since the epoch and on a whole second, while the warning shows. */
  readonly deadline: number | undefined
  /** What holds the session now. While anything does, it never times out. */
  readonly holds: readonly string[]
}

export type IdleTimeout = {
  readonly options: IdleTimeoutOptions
  getSnapshot(): IdleSnapshot
  subscribe(listener: () => void): () => void
  /** Counts as activity, unless the warning is showing: then only `stay` keeps the session. */
  activity(): void
  /** Ends the warning and starts counting again, in every tab. Refused once the session has ended. */
  stay(): Allowed
  /** Ends the session now (the warning's "Sign out"), as running out would. */
  end(reason?: SessionEndReason): Promise<void>
  /** Runs `listener` too when the session ends here, after `onIdle`. Returns the cleanup. */
  onIdle(listener: () => void | Promise<void>): () => void
  /** Holds the session under `name` until the release runs: `const release = timeout.hold("upload")`. */
  hold(name: string): () => void
  /** Listens for activity and the other tabs, and starts the clock. Returns the cleanup; browser only. */
  attach(target?: EventTarget): () => void
}

const defaultEvents = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart", "scroll"] as const
const activityThrottle = 1000
const defaultWarning = 60_000
const channelPrefix = "app-sdk-idle"
const endReasons = valuesOf(SessionEndReason)

const onWholeSecond = (time: number) => Math.ceil(time / 1000) * 1000

function channelName(crossTab: IdleTimeoutOptions["crossTab"]) {
  return isString(crossTab) ? `${channelPrefix}:${crossTab}` : channelPrefix
}

/**
 * The session's idle timeout: one timer for the next change (the warning, then the end) rather than a tick, a
 * warning phase before the end, activity shared between tabs, and named holds. Ending calls `endSession("idle")`, so
 * drafts flush, then `onIdle`.
 */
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
  let snapshot: IdleSnapshot = { phase: IdlePhase.active, deadline: undefined, holds: holds.names() }
  const listeners = new Set<() => void>()
  const idleListeners = new Set<() => void | Promise<void>>()

  const write = (next: Partial<IdleSnapshot>) => {
    const merged = { ...snapshot, ...next }
    if (merged.phase === snapshot.phase && merged.deadline === snapshot.deadline && merged.holds === snapshot.holds)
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
    if (snapshot.phase === IdlePhase.idle) return
    clear()
    write({ phase: IdlePhase.idle, deadline: undefined })
    if (broadcast) post({ kind: MessageKind.idle, reason })
    await endSession(reason)
    await options.onIdle?.()
    await Promise.all(Array.from(idleListeners, async (listener) => listener()))
  }

  function schedule() {
    if (snapshot.phase === IdlePhase.idle) return
    const at = now()
    if (holds.names().length > 0) {
      touch(at)
      write({ phase: IdlePhase.active, deadline: undefined })
      wakeAt(at + keepAliveEvery)
      return
    }
    const idleAt = onWholeSecond(lastActive + after)
    const warnAt = idleAt - warnFor
    if (at >= idleAt) {
      void finish(SessionEndReason.idle, true)
      return
    }
    if (at >= warnAt) {
      write({ phase: IdlePhase.warning, deadline: idleAt })
      wakeAt(idleAt)
      return
    }
    write({ phase: IdlePhase.active, deadline: undefined })
    wakeAt(warnAt)
  }

  const onMessage = (message: unknown) => {
    if (!isRecord(message) || snapshot.phase === IdlePhase.idle) return
    if (message.kind === MessageKind.idle) {
      void finish(isOneOf(endReasons, message.reason) ? message.reason : SessionEndReason.idle, false)
      return
    }
    if (message.kind !== MessageKind.activity || !isNumber(message.at)) return
    lastActive = Math.max(lastActive, message.at)
    if (timer !== undefined) schedule()
  }

  const onHolds = () => {
    write({ holds: holds.names() })
    if (holds.names().length === 0) touch(now())
    if (timer !== undefined) schedule()
  }

  const activity = () => {
    if (snapshot.phase !== IdlePhase.active) return
    const at = now()
    if (at - lastActive < activityThrottle) return
    touch(at)
  }

  return {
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
      if (snapshot.phase === IdlePhase.idle) return refuse("the session has already ended")
      lastPosted = 0
      touch(now())
      schedule()
      return true
    },
    end: (reason = SessionEndReason.logout) => finish(reason, true),
    onIdle(listener) {
      idleListeners.add(listener)
      return () => {
        idleListeners.delete(listener)
      }
    },
    hold: (name) => holds.hold(name),
    attach(target) {
      const events = options.events ?? defaultEvents
      const on = target ?? (typeof window === ValueType.undefined ? undefined : window)
      const onVisible = () => {
        if (timer !== undefined) schedule()
      }
      for (const event of events) on?.addEventListener(event, activity, { passive: true, capture: true })
      const page = typeof document === ValueType.undefined ? undefined : document
      page?.addEventListener("visibilitychange", onVisible)
      channel = options.crossTab === false ? undefined : (options.channel ?? tabChannel(channelName(options.crossTab)))
      const offChannel = channel?.subscribe(onMessage)
      const offHolds = holds.subscribe(onHolds)
      write({ phase: IdlePhase.active, deadline: undefined, holds: holds.names() })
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
  }
}
