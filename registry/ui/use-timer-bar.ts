"use client"

import { announce } from "@ui-sdk/core"
import { useEffect, useEffectEvent, useRef, useSyncExternalStore } from "react"

const FINAL_STRETCH_S = 10
const PUNCTUAL_MS = 2000
const MAX_REMEMBERED = 64

const finished = new Set<string>()

function claimFinish(key: string) {
  if (finished.has(key)) return false
  finished.add(key)
  if (finished.size > MAX_REMEMBERED) {
    for (const oldest of finished) {
      finished.delete(oldest)
      break
    }
  }
  return true
}

/**
 * Runs `onFinish` once per `endsAt` and `id` while the page is loaded, whichever bar sees it first. `late` when the
 * deadline passed before the bar mounted, while the page was hidden, or in a suspended tab.
 */
function useTimerFinish(
  endsAt: number | undefined,
  over: boolean,
  id: string | undefined,
  onFinish: (late: boolean) => void,
) {
  const watchedSince = useRef(0)
  const finish = useEffectEvent(onFinish)

  useEffect(() => {
    if (endsAt === undefined) return undefined
    watchedSince.current = Date.now()
    const onShow = () => {
      if (!document.hidden) watchedSince.current = Date.now()
    }
    window.addEventListener("visibilitychange", onShow, true)
    window.addEventListener("pageshow", onShow, true)
    return () => {
      window.removeEventListener("visibilitychange", onShow, true)
      window.removeEventListener("pageshow", onShow, true)
    }
  }, [endsAt])

  useEffect(() => {
    if (endsAt === undefined || !over || !claimFinish(`${id ?? ""}:${String(endsAt)}`)) return
    const unseen = endsAt <= watchedSince.current
    finish(unseen || document.hidden || Date.now() - endsAt > PUNCTUAL_MS)
  }, [endsAt, over, id])
}

export const TimerBarPhase = { counting: "counting", final: "final", over: "over" } as const
export type TimerBarPhase = (typeof TimerBarPhase)[keyof typeof TimerBarPhase]

function phaseOf(seconds: number): TimerBarPhase {
  if (seconds > FINAL_STRETCH_S) return "counting"
  return seconds > 0 ? "final" : "over"
}

/** Announces politely as a running timer enters its last ten seconds and as it ends; never on the first render. */
function useTimerAnnouncements(
  endsAt: number | undefined,
  seconds: number,
  text: { remaining: (seconds: number) => string; finished: string },
) {
  const phase = endsAt === undefined ? undefined : phaseOf(seconds)
  const previous = useRef<TimerBarPhase | undefined>(undefined)
  const say = useEffectEvent((message: typeof TimerBarPhase.final | typeof TimerBarPhase.over) => {
    announce(message === TimerBarPhase.final ? text.remaining(seconds) : text.finished)
  })

  useEffect(() => {
    const before = previous.current
    previous.current = phase
    if (phase === TimerBarPhase.final && before === TimerBarPhase.counting) say("final")
    if (phase === TimerBarPhase.over && (before === TimerBarPhase.counting || before === TimerBarPhase.final))
      say("over")
  }, [phase])
}

const never = () => () => undefined

function useHydrated() {
  return useSyncExternalStore(
    never,
    () => true,
    () => false,
  )
}

export { useHydrated, useTimerAnnouncements, useTimerFinish }
