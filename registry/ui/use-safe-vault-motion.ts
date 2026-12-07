import { useEffectEvent, useLayoutEffect, useState, useSyncExternalStore } from "react"

import {
  denyMs,
  motionLength,
  motionTowards,
  poseAt,
  resting,
  type SafeVaultMotion,
} from "@/components/ui/safe-vault-timeline"

type SafeVaultStatus = "locked" | "denied" | "unlocked"

/** What shows the vault: nothing yet while the 3D safe may still come, the 3D safe, or the drawn door without it. */
type SafeVaultRenderer = "pending" | "3d" | "drawn"

/**
 * The vault's motion; whether its contents are open (unlocked, and done moving when the 3D safe shows it or may still
 * come); and whether they are closing: locked, but still on the plaque while the 3D door shuts over them.
 */
type VaultMotionSnapshot = { motion: SafeVaultMotion; open: boolean; closing: boolean }

const ignore = () => {}

const pendingOpenMs = 2500

const epochNow = () => performance.timeOrigin + performance.now()
const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches

function createVaultMotion(initial: SafeVaultStatus) {
  let status = initial
  let renderer: SafeVaultRenderer = "pending"
  let motion = resting(initial === "unlocked" ? "unlocked" : "locked", 0)
  let played: SafeVaultMotion | null = null
  let snapshot: VaultMotionSnapshot = { motion, open: initial === "unlocked", closing: false }
  let motionTimer: ReturnType<typeof setTimeout> | undefined
  let denialTimer: ReturnType<typeof setTimeout> | undefined
  let pendingTimer: ReturnType<typeof setTimeout> | undefined
  let onDenialPlayed = ignore
  let onRelocked = ignore
  const listeners = new Set<() => void>()

  const publish = () => {
    const open = status === "unlocked" && (renderer === "drawn" || motion.kind === "unlocked" || played === motion)
    const closing = status !== "unlocked" && renderer === "3d" && motion.kind === "locking" && played !== motion
    if (snapshot.motion === motion && snapshot.open === open && snapshot.closing === closing) return
    snapshot = { motion, open, closing }
    for (const listener of listeners) listener()
  }

  const move = (next: SafeVaultMotion, now: number) => {
    motion = next
    clearTimeout(motionTimer)
    if (next.kind === "unlocking" || next.kind === "locking") {
      motionTimer = setTimeout(
        () => {
          played = next
          publish()
        },
        Math.max(0, next.since + motionLength(next) - now),
      )
    }
  }

  const unlock = (now: number) => {
    move(reducedMotion() ? resting("unlocked", now) : motionTowards("unlocking", poseAt(motion, now), now), now)
  }

  const unlockOnceShown = () => {
    pendingTimer = setTimeout(() => {
      const now = epochNow()
      move(resting("unlocked", now), now)
      publish()
    }, pendingOpenMs)
  }

  return {
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    snapshot: () => snapshot,
    setStatus(next: SafeVaultStatus) {
      if (next === status) return
      const from = status
      status = next
      const now = epochNow()
      const reduce = reducedMotion()
      const current = poseAt(motion, now)
      clearTimeout(pendingTimer)
      if (next === "unlocked") {
        if (renderer === "pending") unlockOnceShown()
        else unlock(now)
      } else if (from === "unlocked") {
        move(reduce || renderer !== "3d" ? resting("locked", now) : motionTowards("locking", current, now), now)
        onRelocked()
      } else if (next === "denied") move(reduce ? resting("locked", now) : motionTowards("denied", current, now), now)
      clearTimeout(denialTimer)
      if (next === "denied")
        denialTimer = setTimeout(
          () => {
            onDenialPlayed()
          },
          reduce ? 0 : denyMs,
        )
      publish()
    },
    setRenderer: (next: SafeVaultRenderer) => {
      if (next === renderer) return
      renderer = next
      clearTimeout(pendingTimer)
      if (status === "unlocked" && motion.kind !== "unlocked") {
        if (next === "pending") unlockOnceShown()
        else if (motion.kind !== "unlocking") unlock(epochNow())
      }
      publish()
    },
    handle(handlers: { denialPlayed: () => void; relocked: () => void }) {
      onDenialPlayed = handlers.denialPlayed
      onRelocked = handlers.relocked
    },
    dispose() {
      clearTimeout(motionTimer)
      clearTimeout(denialTimer)
      clearTimeout(pendingTimer)
    },
  }
}

/**
 * Turns the vault's status into the motion its safe plays: unlocking (bolts, the door, the zoom onto the plaque),
 * locking, and the dial's shake when denied, at once under reduced motion. An unlock while the 3D safe is still loading
 * plays once it shows, or opens at once if it takes over 2.5 s. `denialPlayed` runs once the shake ends,
 * and `relocked` when an unlocked vault locks again.
 */
function useSafeVaultMotion(status: SafeVaultStatus, handlers: { denialPlayed: () => void; relocked: () => void }) {
  const [store] = useState(() => createVaultMotion(status))
  const snapshot = useSyncExternalStore(store.subscribe, store.snapshot, store.snapshot)
  const denialPlayed = useEffectEvent(handlers.denialPlayed)
  const relocked = useEffectEvent(handlers.relocked)

  useLayoutEffect(() => {
    store.handle({
      denialPlayed: () => {
        denialPlayed()
      },
      relocked: () => {
        relocked()
      },
    })
    return () => {
      store.dispose()
    }
  }, [store])

  useLayoutEffect(() => {
    store.setStatus(status)
  }, [store, status])

  return { ...snapshot, setRenderer: store.setRenderer }
}

export { createVaultMotion, useSafeVaultMotion }
export type { SafeVaultRenderer, SafeVaultStatus, VaultMotionSnapshot }
