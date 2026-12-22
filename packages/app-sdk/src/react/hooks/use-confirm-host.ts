"use client"

import { useEffect, useState } from "react"

import { inProduction } from "../../core/development.ts"
import type { DialogQueue } from "../../dialogs/dialogs.ts"

/**
 * In development, fails the render when an action that confirms mounts with no dialog host under its `DataLayer`, once
 * every host of the same commit has attached: its press would refuse instead of asking. In production the press still
 * refuses, and never runs unconfirmed.
 */
export function useConfirmHost(confirms: boolean, dialogs: DialogQueue, what: string): void {
  const [missing, setMissing] = useState(false)
  useEffect(() => {
    if (!confirms || inProduction()) return undefined
    let live = true
    // Spec: a host rendered after the action attaches in the same commit's effects, which have all run by the microtask.
    void Promise.resolve().then(() => {
      if (live && dialogs.getSnapshot().host === undefined) setMissing(true)
    })
    return () => {
      live = false
    }
  }, [confirms, dialogs])
  if (missing)
    throw new Error(
      `${what} asks before it runs, and nothing under the <DataLayer> can ask: render <NavDialogs /> under it.`,
    )
}
