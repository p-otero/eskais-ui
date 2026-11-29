import { definePrimitive, dispatch, type ChangeDetails } from "@ui-sdk/core"

import { settled, unavailable } from "@/lib/action-refusal"
import { adjustTimer, pauseTimer, resumeTimer, type CountdownTimer } from "@/lib/countdown-timer"

type TimerChangeReason = "adjust" | "pause" | "resume" | "skip" | "finish"

/** `late`, on `finish`: the deadline passed while the page was hidden or before the bar mounted. */
type TimerChangeDetails = ChangeDetails<TimerChangeReason> & { late?: boolean }

type TimerBarOptions = {
  /** The timer, or `null` for none. */
  timer?: CountdownTimer | null
  /** Runs with the next timer, `null` once it's skipped or finished. */
  onTimerChange?: (next: CountdownTimer | null, details: TimerChangeDetails) => void
}

const noTimer = "isn't available: no timer is set"

const timerBar = definePrimitive({
  name: "timer-bar",
  options: { timer: "value", onTimerChange: "callback" },
  controlled: ["timer"],
  state: (options: TimerBarOptions): { timer: CountdownTimer | null } => ({ timer: options.timer ?? null }),
  sync: (options) => ({ timer: options.timer ?? null }),
  api: (context) => {
    const current = () => context.store.get().timer
    const emit = (next: CountdownTimer | null, reason: TimerChangeReason, event?: Event) =>
      !dispatch(context, "onTimerChange", next, { reason, event })
    return {
      /** Adds milliseconds, or takes them with a negative number; taking all that's left skips the timer. */
      adjust(deltaMs: unknown, event?: Event) {
        const timer = current()
        if (!timer) return unavailable("adjust", noTimer, { event })
        if (typeof deltaMs !== "number" || !Number.isFinite(deltaMs) || deltaMs === 0) {
          return unavailable("adjust", "takes the milliseconds to add, negative to take them", { event })
        }
        const next = adjustTimer(timer, deltaMs)
        return settled(emit(next, next === null ? "skip" : "adjust", event), "adjust", { event })
      },
      pause(event?: Event) {
        const timer = current()
        if (!timer) return unavailable("pause", noTimer, { event })
        if (timer.status === "paused") return true
        const next = pauseTimer(timer)
        if (next === null) return unavailable("pause", "isn't available: the timer is over", { event })
        return settled(emit(next, "pause", event), "pause", { event })
      },
      resume(event?: Event) {
        const timer = current()
        if (!timer) return unavailable("resume", noTimer, { event })
        if (timer.status === "running") return true
        return settled(emit(resumeTimer(timer), "resume", event), "resume", { event })
      },
      skip(event?: Event) {
        if (!current()) return unavailable("skip", noTimer, { event })
        return settled(emit(null, "skip", event), "skip", { event })
      },
      finish(late: boolean) {
        dispatch(context, "onTimerChange", null, { reason: "finish", ...(late ? { late } : {}) })
      },
    }
  },
  slots: (slot) => ({
    root: slot({ role: "group", attrs: (state) => ({ "data-status": state.timer?.status }) }),
  }),
  agent: { actions: ["adjust", "pause", "resume", "skip"], shown: (state) => state.timer !== null },
})

export { timerBar }
export type { TimerBarOptions, TimerChangeDetails, TimerChangeReason }
