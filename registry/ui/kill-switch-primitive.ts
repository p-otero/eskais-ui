import { definePrimitive } from "@ui-sdk/core"

import { unavailable } from "@/lib/action-refusal"

export const KillSwitchState = {
  running: "running",
  unsent: "unsent",
  stopping: "stopping",
  stopped: "stopped",
  unknown: "unknown",
} as const
export type KillSwitchState = (typeof KillSwitchState)[keyof typeof KillSwitchState]

/** What the component shows: the app's state, or what it knows about a stop order the app hasn't confirmed. */
type KillSwitchDisplay = KillSwitchState | "sending"

type KillSwitchOptions = {
  state: KillSwitchState
  onStop: () => unknown
  /** Takes back a stop order that never arrived, when the app keeps one of its own (`state="unsent"`). */
  onWithdraw?: () => unknown
}

type KillSwitchStore = {
  state: KillSwitchState
  /** The order this component sent: on its way, not arrived, or arrived and waiting for the app's state. */
  order: "sending" | typeof KillSwitchState.unsent | "sent" | null
  /** An automatic retry is on its way; the display stays `unsent` meanwhile. */
  retrying: boolean
  online: boolean
  error: unknown
}

function displayOf(store: KillSwitchStore): KillSwitchDisplay {
  if (store.state === KillSwitchState.stopped || store.state === KillSwitchState.stopping) return store.state
  if (store.order === "sent") return "stopping"
  if (store.order === KillSwitchState.unsent || store.retrying) return "unsent"
  if (store.order === "sending") return store.online ? "sending" : "unsent"
  return store.state
}

/**
 * A stop for everything an agent does. `stop` sends the order on the first call, never twice at once, and says plainly
 * when it hasn't arrived; `retry` on the network's return happens only while mounted.
 */
const killSwitch = definePrimitive({
  name: "kill-switch",
  options: { state: "string", onStop: "action", onWithdraw: "callback" },
  state: (options: KillSwitchOptions): KillSwitchStore => ({
    state: options.state,
    order: null,
    retrying: false,
    online: true,
    error: null,
  }),
  sync: (options) => ({ state: options.state }),
  api: (context) => {
    let inFlight: Promise<unknown> | null = null
    context.onOptions((options) => {
      if (options.state === KillSwitchState.stopping || options.state === KillSwitchState.stopped)
        context.store.set({ order: null, error: null })
    })

    const send = (automatic: boolean) => {
      if (inFlight) return inFlight
      context.store.set(automatic ? { retrying: true } : { order: "sending", error: null })
      const run = new Promise<unknown>((resolve) => {
        resolve(context.options().onStop())
      })
      inFlight = run.then(
        () => {
          inFlight = null
          const current = context.store.get().state
          const arrived = current === KillSwitchState.stopping || current === KillSwitchState.stopped
          context.store.set({ order: arrived ? null : "sent", retrying: false, error: null })
          return true
        },
        (error: unknown) => {
          inFlight = null
          context.store.set({ order: "unsent", retrying: false, error })
          throw error
        },
      )
      return inFlight
    }

    const waiting = () => {
      const store = context.store.get()
      return store.order === KillSwitchState.unsent || (store.order === null && store.state === KillSwitchState.unsent)
    }

    return {
      /** Sends the stop order, or returns the one on its way; already stopped or stopping is already there. */
      stop(event?: Event) {
        const display = displayOf(context.store.get())
        if (display === KillSwitchState.stopped || display === KillSwitchState.stopping) return true
        const result = send(false)
        if (event) result.then(undefined, () => undefined)
        return result
      },
      /** The network came back: an order that didn't arrive goes again, once. */
      reconnected() {
        context.store.set({ online: true })
        if (waiting() && !inFlight) send(true).then(undefined, () => undefined)
      },
      disconnected() {
        context.store.set({ online: false })
      },
      /** Takes back an order that never arrived. */
      withdraw(event?: Event) {
        if (inFlight) return unavailable("withdraw", "isn't available while the order is on its way", { event })
        if (!waiting()) return unavailable("withdraw", "has no unsent order to take back", { event })
        const store = context.store.get()
        context.store.set({ order: null, error: null })
        if (store.state === KillSwitchState.unsent) context.options().onWithdraw?.()
        return true
      },
    }
  },
  slots: (slot) => ({
    root: slot<{}, KillSwitchStore & { display: KillSwitchDisplay; busy: boolean }>({
      role: "group",
      state: (store) => ({ ...store, display: displayOf(store), busy: store.order === "sending" || store.retrying }),
      attrs: (store) => ({ "data-state": displayOf(store) }),
    }),
  }),
  agent: { actions: ["stop"] },
})

export { displayOf, killSwitch }
export type { KillSwitchDisplay, KillSwitchOptions, KillSwitchStore }
