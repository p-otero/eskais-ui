"use client"

import { useEffect, useMemo, useState, useSyncExternalStore } from "react"

import { usePageRun } from "@/components/ui/use-page-run"
import { pageReading } from "@/lib/page-step-changes"
import { pageTitle, rowsLike, type PageRow } from "@/lib/page-step-dom"
import type { PersonDetection } from "@/lib/page-step-watch"
import { createRecording } from "@/lib/process-recording"
import { createProcessSession } from "@/lib/process-session"
import { createProcessStorage, type ProcessStorage } from "@/lib/process-storage"
import { changesOf } from "@/lib/recorded-process"

type ProcessRecorderState = {
  storage: ProcessStorage | undefined
  detection: PersonDetection | undefined
  suggestName: (changes: string[], page: string) => string
}

/** The recorder's session as React state, alive while the component is. */
function useProcessRecorder({ storage, detection, suggestName }: ProcessRecorderState) {
  const controls = usePageRun()
  const { run } = controls
  const [recording] = useState(() => createRecording(detection))
  const [session] = useState(() =>
    createProcessSession({
      storage: storage ?? createProcessStorage(),
      run,
      recording,
      suggestName: (steps) => suggestName(changesOf(steps), steps[0]?.page?.title ?? pageTitle()),
    }),
  )
  const state = useSyncExternalStore(session.subscribe, session.get, session.get)
  useEffect(() => session.connect(), [session])
  return { session, state, recording, controls }
}

const noRows: PageRow[] = []

/**
 * The rows a process can run on: those of the table on the page, ticked there or in the panel. What the panel says
 * wins over the table for the rows the person touched here.
 */
function useProcessRows(recorded: string | undefined) {
  const rows = useMemo(() => pageReading(() => (recorded === undefined ? noRows : rowsLike(recorded))), [recorded])
  const shown = useSyncExternalStore(rows.subscribe, rows.get, () => noRows)
  const [touched, setTouched] = useState<Record<string, boolean>>({})
  return {
    names: shown.map(({ name }) => name),
    chosen: shown.filter(({ name, selected }) => touched[name] ?? selected).map(({ name }) => name),
    choose: (names: readonly string[], isChosen: boolean) => {
      setTouched((before) => ({ ...before, ...Object.fromEntries(names.map((name) => [name, isChosen])) }))
    },
  }
}

export { useProcessRecorder, useProcessRows }
