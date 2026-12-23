import { useState } from "react"

import { Button } from "@/components/ui/button"
import { TimerBar, type TimerBarText } from "@/components/ui/timer-bar"
import { startTimer, type CountdownTimer } from "@/lib/countdown-timer"
import { TimerChangeReason } from "@/components/ui/timer-bar-primitive"

const REST_MS = 90_000

const text: TimerBarText = {
  timer: "Rest timer",
  pause: "Pause",
  resume: "Resume",
  skip: "Skip rest",
  increase: (seconds) => `Add ${String(seconds)} seconds`,
  decrease: (seconds) => `Remove ${String(seconds)} seconds`,
  remaining: (seconds) => `${String(seconds)} seconds left`,
  finished: "Rest is over",
}

export default function TimerBarDemo() {
  const [timer, setTimer] = useState<CountdownTimer | null>({ status: "paused", remainingMs: 75_000 })
  const [ended, setEnded] = useState("")

  return (
    <div className="flex w-full max-w-sm flex-col gap-items">
      <TimerBar
        timer={timer}
        durationMs={REST_MS}
        label="Rest"
        text={text}
        onTimerChange={(next, { reason, late }) => {
          setTimer(next)
          if (reason === TimerChangeReason.finish) setEnded(late ? "It ended while you were away." : "Rest is over.")
        }}
      />
      {timer ? null : (
        <Button
          variant="outline"
          onClick={() => {
            setEnded("")
            setTimer(startTimer(REST_MS))
          }}
        >
          Start rest
        </Button>
      )}
      <p className="min-h-lh text-body-sm text-muted-foreground">{ended}</p>
    </div>
  )
}
