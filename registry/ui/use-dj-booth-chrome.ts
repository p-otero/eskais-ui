import { useEffect, useMemo, useState, useSyncExternalStore, type RefObject } from "react"

import { createBoothRecorder, RecorderPhase, type RecorderState } from "@/components/ui/dj-booth-recorder"

const narrowWidth = 640

/**
 * Whether the booth stacks its chrome under the stage, as on a phone held upright, from its own width, so it holds
 * embedded in a column too.
 */
function useNarrowBooth(root: RefObject<HTMLElement | null>) {
  const [narrow, setNarrow] = useState(false)
  useEffect(() => {
    const element = root.current
    if (!element || typeof ResizeObserver !== "function") return
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setNarrow(entry.contentRect.width < narrowWidth)
    })
    observer.observe(element)
    return () => {
      observer.disconnect()
    }
  }, [root])
  return narrow
}

const subscribeFullscreen = (changed: () => void) => {
  document.addEventListener("fullscreenchange", changed)
  return () => {
    document.removeEventListener("fullscreenchange", changed)
  }
}

/**
 * Whether `root` fills the screen, whether the browser lets it (not on an iPhone), and a toggle. Escape and the
 * browser's own exit end it, and the state follows.
 */
function useFullscreen(root: RefObject<HTMLElement | null>) {
  const full = useSyncExternalStore(
    subscribeFullscreen,
    () => root.current !== null && document.fullscreenElement === root.current,
    () => false,
  )
  const enabled = useSyncExternalStore(
    subscribeFullscreen,
    () => document.fullscreenEnabled,
    () => false,
  )
  const toggle = () => {
    if (document.fullscreenElement) void document.exitFullscreen()
    else void root.current?.requestFullscreen().catch(() => undefined)
  }
  return { full, enabled, toggle }
}

const serverRecorder: RecorderState = { phase: RecorderPhase.idle, recording: null }

/**
 * A recorder for the booth's master, alive as long as the booth, its state and whether this browser can record, which
 * a server render doesn't know.
 */
function useRecorder() {
  const recorder = useMemo(() => createBoothRecorder(), [])
  useEffect(
    () => () => {
      recorder.dispose()
    },
    [recorder],
  )
  const state = useSyncExternalStore(recorder.subscribe, recorder.state, () => serverRecorder)
  const supported = useSyncExternalStore(
    recorder.subscribe,
    () => recorder.supported,
    () => false,
  )
  return { recorder, state, supported }
}

/** Whole seconds since `since` (wall clock, ms), ticking once a second while it's set. */
function useElapsed(since: number | null) {
  const [now, setNow] = useState(() => (since === null ? 0 : Date.now()))
  useEffect(() => {
    if (since === null) return
    const id = setInterval(() => {
      setNow(Date.now())
    }, 1000)
    return () => {
      clearInterval(id)
    }
  }, [since])
  return since === null ? 0 : Math.max(0, Math.floor((now - since) / 1000))
}

/** Whether `stamp` (any value that changes on each event) changed in the last `holdMs`. */
function useRecent(stamp: number, holdMs: number) {
  const [expired, setExpired] = useState(0)
  useEffect(() => {
    if (stamp === 0) return
    const id = setTimeout(() => {
      setExpired(stamp)
    }, holdMs)
    return () => {
      clearTimeout(id)
    }
  }, [stamp, holdMs])
  return stamp !== 0 && expired !== stamp
}

export { useElapsed, useFullscreen, useNarrowBooth, useRecent, useRecorder }
