import { useEffectEvent, useLayoutEffect, useState, useSyncExternalStore } from "react"

import {
  denyMs,
  motionLength,
  motionTowards,
  poseAt,
  resting,
  type SafeVaultMotion,
  SafeVaultMotionKind,
} from "@/components/ui/safe-vault-timeline"
import { prefersReducedMotion } from "@/components/ui/use-media-query"
import { StageRenderer } from "@/lib/three-stage"

export const SafeVaultStatus = { locked: "locked", denied: "denied", unlocked: "unlocked" } as const
export type SafeVaultStatus = (typeof SafeVaultStatus)[keyof typeof SafeVaultStatus]

/** What shows the vault: nothing yet while the 3D safe may still come, the 3D safe, or the drawn door without it. */
export type SafeVaultRenderer = StageRenderer

/**
 * The vault's motion; whether its contents are open (unlocked, and done moving when the 3D safe shows it or may still
 * come); and whether they are closing: locked, but still on the plaque while the 3D door shuts over them.
 */
type VaultMotionSnapshot = { motion: SafeVaultMotion; open: boolean; closing: boolean }

const ignore = () => {}

const pendingOpenMs = 2500

const epochNow = () => performance.timeOrigin + performance.now()
function createVaultMotion(initial: SafeVaultStatus) {
  let status = initial
  let renderer: SafeVaultRenderer = "pending"
  let motion = resting(initial === SafeVaultStatus.unlocked ? "unlocked" : "locked", 0)
  let played: SafeVaultMotion | null = null
  let snapshot: VaultMotionSnapshot = { motion, open: initial === SafeVaultStatus.unlocked, closing: false }
  let motionTimer: ReturnType<typeof setTimeout> | undefined
  let denialTimer: ReturnType<typeof setTimeout> | undefined
  let pendingTimer: ReturnType<typeof setTimeout> | undefined
  let onDenialPlayed = ignore
  let onRelocked = ignore
  const listeners = new Set<() => void>()

  const publish = () => {
    const open =
      status === SafeVaultStatus.unlocked &&
      (renderer === StageRenderer.drawn || motion.kind === SafeVaultMotionKind.unlocked || played === motion)
    const closing =
      status !== SafeVaultStatus.unlocked &&
      renderer === StageRenderer.threeD &&
      motion.kind === SafeVaultMotionKind.locking &&
      played !== motion
    if (snapshot.motion === motion && snapshot.open === open && snapshot.closing === closing) return
    snapshot = { motion, open, closing }
    for (const listener of listeners) listener()
  }

  const move = (next: SafeVaultMotion, now: number) => {
    motion = next
    clearTimeout(motionTimer)
    if (next.kind === SafeVaultMotionKind.unlocking || next.kind === SafeVaultMotionKind.locking) {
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
    move(prefersReducedMotion() ? resting("unlocked", now) : motionTowards("unlocking", poseAt(motion, now), now), now)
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
      const reduce = prefersReducedMotion()
      const current = poseAt(motion, now)
      clearTimeout(pendingTimer)
      if (next === SafeVaultStatus.unlocked) {
        if (renderer === StageRenderer.pending) unlockOnceShown()
        else unlock(now)
      } else if (from === SafeVaultStatus.unlocked) {
        move(
          reduce || renderer !== StageRenderer.threeD ? resting("locked", now) : motionTowards("locking", current, now),
          now,
        )
        onRelocked()
      } else if (next === SafeVaultStatus.denied)
        move(reduce ? resting("locked", now) : motionTowards("denied", current, now), now)
      clearTimeout(denialTimer)
      if (next === SafeVaultStatus.denied)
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
      if (status === SafeVaultMotionKind.unlocked && motion.kind !== SafeVaultStatus.unlocked) {
        if (next === StageRenderer.pending) unlockOnceShown()
        else if (motion.kind !== SafeVaultMotionKind.unlocking) unlock(epochNow())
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
export type { VaultMotionSnapshot }
