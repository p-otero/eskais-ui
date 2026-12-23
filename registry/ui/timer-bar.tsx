"use client"

import { usePart, usePrimitive } from "@ui-sdk/react/primitive"
import type { ComponentProps, ReactNode } from "react"
import { PauseIcon, PlayIcon, SkipForwardIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  timerBar,
  type TimerBarOptions,
  type TimerChangeDetails,
  type TimerChangeReason,
} from "@/components/ui/timer-bar-primitive"
import { useSecondsLeft } from "@/components/ui/use-expiry"
import { useHydrated, useTimerAnnouncements, useTimerFinish } from "@/components/ui/use-timer-bar"
import { CountdownStatus, type CountdownTimer } from "@/lib/countdown-timer"
import { formatDuration } from "@/lib/duration-text"
import { cn, cssVars } from "@/lib/utils"

type TimerBarText = {
  /** Names the bar, like "Rest timer". */
  timer: string
  pause: string
  resume: string
  skip: string
  /** Names the button that adds `seconds`, like "Add 15 seconds". */
  increase: (seconds: number) => string
  /** Names the button that takes `seconds` away. */
  decrease: (seconds: number) => string
  /** Announced once, as the last ten seconds begin. */
  remaining: (seconds: number) => string
  /** Announced once, as the timer ends. */
  finished: string
}

type TimerBarProps = Omit<ComponentProps<"div">, "children" | "id"> & {
  timer: CountdownTimer | null
  /** The whole length, for the progress line. */
  durationMs: number
  /**
   * Runs with the next timer. `finish` (with `null`) fires once per `endsAt` and `id` while the page is loaded, and once
   * more, `late`, if a reload brings back a timer you kept: set your timer to `null` on it.
   */
  onTimerChange: NonNullable<TimerBarOptions["onTimerChange"]>
  adjustStepMs?: number
  /** Shown above the time. */
  label?: ReactNode
  /** Tells timers with the same deadline apart, so each one's `finish` fires. */
  id?: string
  text: TimerBarText
}

const buttonClassName = "tabular-nums pointer-coarse:size-(--control-height-touch)"

function stepText(milliseconds: number) {
  const seconds = Math.round(milliseconds / 1000)
  return seconds < 60 ? String(seconds) : formatDuration(seconds)
}

function TimerBarProgress({ fraction, moving }: { fraction: number; moving: boolean }) {
  return (
    <span aria-hidden="true" data-slot="timer-bar-track" className="absolute inset-x-0 top-0 h-1 bg-muted">
      <span
        data-slot="timer-bar-progress"
        data-moving={moving ? "" : undefined}
        className="block size-full origin-left scale-x-(--timer-progress) bg-primary data-moving:transition-transform data-moving:duration-panel data-moving:ease-standard rtl:origin-right"
        style={cssVars({ "--timer-progress": fraction })}
      />
    </span>
  )
}

/** The time left of a running or paused timer, with its buttons; nothing without a timer. */
function TimerBar({
  timer,
  durationMs,
  onTimerChange,
  adjustStepMs = 15_000,
  label,
  id,
  text,
  className,
  ...props
}: TimerBarProps) {
  const handle = usePrimitive(timerBar, { timer, onTimerChange })
  const { api } = handle
  const endsAt = timer?.status === CountdownStatus.running ? timer.endsAt : undefined
  const secondsLeft = useSecondsLeft(endsAt)
  const hydrated = useHydrated()
  const paused = timer?.status === CountdownStatus.paused
  const seconds = paused ? Math.ceil(timer.remainingMs / 1000) : secondsLeft
  const known = hydrated || paused

  useTimerFinish(endsAt, hydrated && endsAt !== undefined && secondsLeft === 0, id, (late) => {
    api.finish(late)
  })
  useTimerAnnouncements(hydrated ? endsAt : undefined, seconds, text)

  const fraction = known && durationMs > 0 ? Math.min(1, (seconds * 1000) / durationMs) : 1
  const stepSeconds = Math.round(adjustStepMs / 1000)
  const bar = usePart(
    handle,
    "root",
    {},
    {
      "aria-label": text.timer,
      ...props,
      className: cn(
        "relative flex min-w-0 items-center gap-items overflow-hidden rounded-surface border bg-card/(--glass-opacity) p-inline ps-control-x text-card-foreground",
        className,
      ),
      children: (
        <>
          <TimerBarProgress fraction={fraction} moving={!paused && known} />
          <p role="timer" data-slot="timer-bar-time" className="flex min-w-0 flex-1 flex-col">
            {label === undefined ? null : <span className="truncate text-caption text-muted-foreground">{label}</span>}
            <span className={cn("text-title tabular-nums", known ? undefined : "invisible")}>
              {formatDuration(known ? seconds : Math.ceil(durationMs / 1000))}
            </span>
          </p>
          <span className="flex shrink-0 items-center gap-px">
            <Button
              variant="ghost"
              size="icon"
              aria-label={text.decrease(stepSeconds)}
              className={buttonClassName}
              onClick={(event) => api.adjust(-adjustStepMs, event.nativeEvent)}
            >
              {`−${stepText(adjustStepMs)}`}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={text.increase(stepSeconds)}
              className={buttonClassName}
              onClick={(event) => api.adjust(adjustStepMs, event.nativeEvent)}
            >
              {`+${stepText(adjustStepMs)}`}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={paused ? text.resume : text.pause}
              className={buttonClassName}
              onClick={(event) => (paused ? api.resume(event.nativeEvent) : api.pause(event.nativeEvent))}
            >
              {paused ? <PlayIcon /> : <PauseIcon />}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={text.skip}
              className={buttonClassName}
              onClick={(event) => api.skip(event.nativeEvent)}
            >
              <SkipForwardIcon className="rtl:-scale-x-100" />
            </Button>
          </span>
        </>
      ),
    },
    "div",
  )
  return timer === null ? null : bar
}

export { TimerBar }
export type { TimerBarOptions, TimerBarProps, TimerBarText, TimerChangeDetails, TimerChangeReason }
