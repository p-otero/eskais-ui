/** An absolute deadline (epoch ms), so it survives a hidden tab, a suspended phone and a reload; or the time kept. */
export const CountdownStatus = {
  running: "running",
  paused: "paused",
} as const
export type CountdownStatus = (typeof CountdownStatus)[keyof typeof CountdownStatus]

type CountdownTimer =
  | { status: typeof CountdownStatus.running; endsAt: number }
  | { status: typeof CountdownStatus.paused; remainingMs: number }

/** A running timer that ends `durationMs` from `now`. */
function startTimer(durationMs: number, now: number = Date.now()): CountdownTimer {
  return { status: "running", endsAt: now + Math.max(0, durationMs) }
}

/** The milliseconds left, never below 0; 0 without a timer. */
function timerRemaining(timer: CountdownTimer | null, now: number = Date.now()): number {
  if (timer === null) return 0
  return Math.max(0, timer.status === CountdownStatus.running ? timer.endsAt - now : timer.remainingMs)
}

/** The timer with `deltaMs` more (or less) left, in the same status; `null` when nothing would be left. */
function adjustTimer(timer: CountdownTimer, deltaMs: number, now: number = Date.now()): CountdownTimer | null {
  const remainingMs = timerRemaining(timer, now) + deltaMs
  if (remainingMs <= 0) return null
  return timer.status === CountdownStatus.running
    ? { status: "running", endsAt: now + remainingMs }
    : { ...timer, remainingMs }
}

/** The timer stopped with what it has left; one that already passed its deadline has nothing to keep: `null`. */
function pauseTimer(timer: CountdownTimer, now: number = Date.now()): CountdownTimer | null {
  const remainingMs = timerRemaining(timer, now)
  return remainingMs <= 0 ? null : { status: "paused", remainingMs }
}

/** The timer running again from what it has left; one already running stays as it is. */
function resumeTimer(timer: CountdownTimer, now: number = Date.now()): CountdownTimer {
  return timer.status === CountdownStatus.running ? timer : startTimer(timer.remainingMs, now)
}

export { adjustTimer, pauseTimer, resumeTimer, startTimer, timerRemaining }
export type { CountdownTimer }
