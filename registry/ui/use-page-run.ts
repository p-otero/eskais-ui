"use client"

import { useEffect, useState, useSyncExternalStore } from "react"

import type { UndoneStep } from "@/lib/page-step-act"
import { createRun, undoRun, type RunSettings, type RunState } from "@/lib/page-step-run"

/** A run of steps as state for a panel, and its undo once it ends. It stops when the component goes. */
function usePageRun(settings?: RunSettings) {
  const [run] = useState(() => createRun(settings))
  const state = useSyncExternalStore(run.subscribe, run.get, run.get)
  const [undone, setUndone] = useState<{ of: RunState; steps: UndoneStep[] } | null>(null)
  const [undoing, setUndoing] = useState<RunState | null>(null)
  useEffect(() => run.stop, [run])
  return {
    run,
    state,
    /** What the undo of this run did, once it has been asked for. */
    undone: undone?.of === state ? undone.steps : null,
    isUndoing: undoing === state,
    undo: async () => {
      const of = run.get()
      setUndoing(of)
      const steps = await undoRun(of)
      setUndone({ of, steps })
      setUndoing(null)
      return steps
    },
  }
}

type PageRunControls = ReturnType<typeof usePageRun>

export { usePageRun }
export type { PageRunControls }
