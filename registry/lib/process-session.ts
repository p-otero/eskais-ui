import { createSessionStorage } from "@ui-sdk/core"

import { samePage, pagePath } from "@/lib/page-step-location"
import { RunStatus, type PageRun, type RunLap } from "@/lib/page-step-run"
import type { PageStep } from "@/lib/page-step"
import type { Recording } from "@/lib/process-recording"
import type { ProcessStorage } from "@/lib/process-storage"
import {
  asksNothing,
  lapsOf,
  newProcess,
  startOfProcess,
  withMoved,
  type RecordedProcess,
} from "@/lib/recorded-process"

/** What the recorder is at. */
const ProcessView = {
  list: "list",
  recording: "recording",
  review: "review",
  prepare: "prepare",
  elsewhere: "elsewhere",
  running: "running",
} as const
type ProcessView = (typeof ProcessView)[keyof typeof ProcessView]

type ProcessState = {
  view: ProcessView
  /** The one being reviewed, prepared or run. */
  process: RecordedProcess | null
  /** Nothing until they've been read. */
  processes: readonly RecordedProcess[] | null
  /** What the storage said when it couldn't read or keep them. */
  failure: string | null
  isFinishing: boolean
}

type ProcessSessionOptions = {
  storage: ProcessStorage
  run: PageRun
  recording: Recording
  suggestName: (steps: readonly PageStep[]) => string
}

const initialState: ProcessState = {
  view: ProcessView.list,
  process: null,
  processes: null,
  failure: null,
  isFinishing: false,
}

const pending = createSessionStorage("process-recorder-pending")

function startsHere(process: RecordedProcess, path = pagePath()) {
  const start = startOfProcess(process)
  return start === undefined || samePage(start.path, path)
}

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

/** Everything the recorder does, with no interface: it records, keeps, prepares and runs a person's processes. */
function createProcessSession({ storage, run, recording, suggestName }: ProcessSessionOptions) {
  const listeners = new Set<() => void>()
  let state = initialState
  let draftSteps: readonly PageStep[] = []

  const set = (next: Partial<ProcessState>) => {
    state = { ...state, ...next }
    for (const listener of listeners) listener()
  }

  const attempt = async (change: () => void | Promise<void>) => {
    try {
      await change()
      set({ failure: null })
      return true
    } catch (error) {
      set({ failure: messageOf(error) })
      return false
    }
  }

  const refresh = () =>
    attempt(async () => {
      set({ processes: await storage.list() })
    })

  const show = (view: ProcessView, process: RecordedProcess | null = null) => {
    set({ view, process, failure: null })
  }

  const toList = () => {
    pending.remove()
    recording.discard()
    run.reset()
    show(ProcessView.list)
  }

  const start = async (process: RecordedProcess, laps: readonly RunLap[]) => {
    pending.remove()
    show(ProcessView.running, process)
    const end = await run.start(laps)
    const ran = withMoved(process, end.moved)
    const lastRun = { at: Date.now(), ok: end.status === RunStatus.done }
    if (await attempt(() => storage.save({ ...ran, lastRun }))) await refresh()
  }

  const open = (process: RecordedProcess) => {
    if (!startsHere(process)) {
      show(ProcessView.elsewhere, process)
    } else if (asksNothing(process)) {
      void start(
        process,
        lapsOf(process, [], () => ({})),
      )
    } else show(ProcessView.prepare, process)
  }

  return {
    get: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    /** Reads the saved processes and follows them, until the returned function runs. */
    connect: () => {
      const unsubscribe = storage.subscribe?.(() => void refresh())
      void refresh().then(() => {
        const waiting = state.processes?.find(({ id }) => id === pending.get())
        if (waiting && startsHere(waiting) && state.view === ProcessView.list) show(ProcessView.prepare, waiting)
      })
      return () => {
        unsubscribe?.()
        recording.discard()
      }
    },
    record: () => {
      run.reset()
      recording.start()
      show(ProcessView.recording)
    },
    finish: async () => {
      set({ isFinishing: true })
      draftSteps = await recording.finish()
      set({ isFinishing: false })
      if (draftSteps.length === 0) show(ProcessView.list)
      else show(ProcessView.review, newProcess([...draftSteps], suggestName(draftSteps)))
    },
    edit: (process: RecordedProcess) => {
      show(ProcessView.review, process)
    },
    save: async (process: RecordedProcess) => {
      const isKept = await attempt(() => storage.save(process))
      if (!isKept) return
      await refresh()
      toList()
    },
    remove: async ({ id }: RecordedProcess) => {
      if (await attempt(() => storage.remove(id))) await refresh()
    },
    /** Runs it at once when it asks for nothing, and otherwise asks first, on the screen it starts on. */
    open,
    /** Remembers to open it when its screen loads, also after a full page load. */
    openOnArrival: ({ id }: RecordedProcess) => {
      pending.set(id)
    },
    start,
    toList,
  }
}

type ProcessSession = ReturnType<typeof createProcessSession>

export { createProcessSession, ProcessView, startsHere }
export type { ProcessSession, ProcessState }
