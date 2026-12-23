"use client"

import { useSyncExternalStore } from "react"

import { Button } from "@/components/ui/button"
import { ControlMarkLook, ControlMarks } from "@/components/ui/control-mark"
import { PageAssistantPanel } from "@/components/ui/page-assistant"
import { PageStepSentence } from "@/components/ui/page-step-sentence"
import { RecorderLamp } from "@/components/ui/process-recorder-lamp"
import { useProcessRecorderLabels } from "@/components/ui/process-recorder-labels"
import { plainSentence, staysInPlace } from "@/lib/page-step-words"
import type { Recording } from "@/lib/process-recording"
import type { ProcessSession } from "@/lib/process-session"

type ProcessRecordingViewProps = { recording: Recording; session: ProcessSession; isFinishing: boolean }

/** What the recorder has heard so far, in sentences, as the person works on the page. */
function ProcessRecordingView({ recording, session, isFinishing }: ProcessRecordingViewProps) {
  const labels = useProcessRecorderLabels()
  const steps = useSyncExternalStore(recording.subscribe, recording.get, recording.get)
  const last = steps.at(-1)
  const finish = () => {
    void session.finish()
  }
  return (
    <>
      <PageAssistantPanel
        folded
        label={labels.recording}
        mark={<RecorderLamp lit />}
        title={labels.recording}
        description={
          <output className="block truncate">{last ? plainSentence(last, labels) : labels.nothingYet}</output>
        }
        stripAction={
          <Button size="sm" loading={isFinishing} onClick={finish}>
            {labels.finish}
          </Button>
        }
        footer={
          <>
            <Button loading={isFinishing} onClick={finish}>
              {labels.finish}
            </Button>
            <Button variant="ghost" onClick={session.toList}>
              {labels.discard}
            </Button>
          </>
        }
      >
        {steps.length === 0 ? (
          <p className="text-body-sm text-muted-foreground">{labels.aboutRecording}</p>
        ) : (
          <ol className="flex flex-col gap-items">
            {steps.map((step, index) => (
              <li
                key={step.id}
                className="flex items-start gap-items transition-opacity duration-panel ease-standard motion-safe:starting:opacity-0"
              >
                <span
                  aria-hidden
                  className="w-4 shrink-0 text-end text-caption leading-(--type-body-sm-leading) text-muted-foreground tabular-nums"
                >
                  {index + 1}
                </span>
                <PageStepSentence step={step} withWhere={!staysInPlace(steps, index)} />
              </li>
            ))}
          </ol>
        )}
      </PageAssistantPanel>
      {last ? <ControlMarks key={last.id} targets={[last.target]} look={ControlMarkLook.heard} /> : null}
    </>
  )
}

export { ProcessRecordingView }
