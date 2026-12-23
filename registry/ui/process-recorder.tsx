"use client"

import { createParts } from "@ui-sdk/react/primitive"
import { useMemo, useSyncExternalStore } from "react"

import { PageAssistant } from "@/components/ui/page-assistant"
import { ProcessElsewhere } from "@/components/ui/process-elsewhere"
import { ProcessList } from "@/components/ui/process-list"
import { ProcessPrepare } from "@/components/ui/process-prepare"
import { processRecorder } from "@/components/ui/process-recorder-primitive"
import {
  ProcessRecorderLabelsContext,
  recorderLabels,
  type ProcessRecorderLabelOverrides,
} from "@/components/ui/process-recorder-labels"
import { ProcessRecordingView } from "@/components/ui/process-recording-view"
import { ProcessReview } from "@/components/ui/process-review"
import { ProcessRun } from "@/components/ui/process-run"
import { useProcessRecorder } from "@/components/ui/use-process-recorder"
import type { PersonDetection } from "@/lib/page-step-watch"
import { ProcessView } from "@/lib/process-session"
import type { ProcessStorage } from "@/lib/process-storage"
import type { RecordedProcess } from "@/lib/recorded-process"

const { Root } = createParts(processRecorder, { root: "div" })

type ProcessRecorderProps = {
  /** Where the processes are kept: this browser by default. Read when the recorder mounts. */
  storage?: ProcessStorage
  labels?: ProcessRecorderLabelOverrides
  /** Follows a link to another screen with the app's router. Without it the browser loads the page. */
  onNavigate?: (href: string, event: Event) => void
  /** Offers each process as a guide, for `guideFromProcess` and a `PageGuide`. */
  onGuide?: (process: RecordedProcess) => void
  /** Shows a button that closes the panel. */
  onClose?: () => void
  /** Tells a person's actions from a script's. Read when the recorder mounts. */
  detection?: PersonDetection
}

/**
 * Records what a person does on the screen they're on and repeats it: on other rows, with other values, any day. It
 * knows nothing about the app beyond its controls. Render it once, in the layout: a run ends when it unmounts.
 */
function ProcessRecorder({ storage, labels, onNavigate, onGuide, onClose, detection }: ProcessRecorderProps) {
  const words = useMemo(() => recorderLabels(labels), [labels])
  const { suggestName } = words
  const { session, state, recording, controls } = useProcessRecorder({ storage, detection, suggestName })
  const recorded = useSyncExternalStore(recording.subscribe, recording.get, recording.get).length
  const { view, process, processes, failure, isFinishing } = state
  const { run, state: runState, undo } = controls
  return (
    <PageAssistant labels={words}>
      <ProcessRecorderLabelsContext value={words}>
        <Root
          aria-label={words.processes}
          session={session}
          run={run}
          undo={undo}
          view={view}
          process={process?.name ?? null}
          processes={processes?.map(({ name }) => name) ?? []}
          recorded={recorded}
          status={runState.status}
          question={runState.confirming}
        >
          {view === ProcessView.list ? (
            <ProcessList state={state} session={session} onGuide={onGuide} onClose={onClose} />
          ) : null}
          {view === ProcessView.recording ? (
            <ProcessRecordingView recording={recording} session={session} isFinishing={isFinishing} />
          ) : null}
          {view === ProcessView.review && process ? (
            <ProcessReview key={process.id} process={process} failure={failure} session={session} />
          ) : null}
          {view === ProcessView.prepare && process ? (
            <ProcessPrepare key={process.id} process={process} session={session} />
          ) : null}
          {view === ProcessView.elsewhere && process ? (
            <ProcessElsewhere process={process} session={session} onNavigate={onNavigate} />
          ) : null}
          {view === ProcessView.running && process ? (
            <ProcessRun name={process.name} controls={controls} session={session} onNavigate={onNavigate} />
          ) : null}
        </Root>
      </ProcessRecorderLabelsContext>
    </PageAssistant>
  )
}

export { ProcessRecorder }
export type { ProcessRecorderProps }
