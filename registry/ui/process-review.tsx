"use client"

import { useState } from "react"

import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { CheckboxRow } from "@/components/ui/checkbox-row"
import { ControlMarkLook, ControlMarks } from "@/components/ui/control-mark"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { PageAssistantPanel } from "@/components/ui/page-assistant"
import { RecorderLamp } from "@/components/ui/process-recorder-lamp"
import { useProcessRecorderLabels } from "@/components/ui/process-recorder-labels"
import { ProcessStepList } from "@/components/ui/process-step-list"
import { rowOfSteps, type PageStep } from "@/lib/page-step"
import type { ProcessSession } from "@/lib/process-session"
import type { RecordedProcess } from "@/lib/recorded-process"

type ProcessReviewProps = { process: RecordedProcess; failure: string | null; session: ProcessSession }

/** A recording before it's kept, or a kept one to change: its name, its steps and which parts it asks for. */
function ProcessReview({ process, failure, session }: ProcessReviewProps) {
  const labels = useProcessRecorderLabels()
  const [draft, setDraft] = useState(process)
  const [pointed, setPointed] = useState<PageStep | null>(null)
  const row = rowOfSteps(draft.steps)
  const name = draft.name.trim()
  return (
    <>
      <PageAssistantPanel
        label={labels.review}
        mark={<RecorderLamp />}
        title={labels.review}
        footer={
          <>
            <Button
              disabled={name === "" || draft.steps.length === 0}
              onClick={() => {
                void session.save({ ...draft, name })
              }}
            >
              {labels.save}
            </Button>
            <Button variant="ghost" onClick={session.toList}>
              {labels.cancel}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-group">
          {failure === null ? null : (
            <Alert tone="destructive">
              <AlertDescription>{labels.failed(failure)}</AlertDescription>
            </Alert>
          )}
          <Field>
            <FieldLabel>{labels.name}</FieldLabel>
            <Input
              value={draft.name}
              onValueChange={(next) => {
                setDraft({ ...draft, name: next })
              }}
            />
          </Field>
          <ProcessStepList
            steps={draft.steps}
            onPoint={setPointed}
            onStepsChange={(steps) => {
              setDraft({ ...draft, steps })
            }}
          />
          {row === undefined ? null : (
            <CheckboxRow
              label={labels.chooseRows}
              description={draft.perRow ? labels.anyRow(row) : labels.alwaysRow(row)}
              checked={draft.perRow}
              onCheckedChange={(checked) => {
                setDraft({ ...draft, perRow: checked === true })
              }}
            />
          )}
        </div>
      </PageAssistantPanel>
      {pointed ? <ControlMarks targets={[pointed.target]} look={ControlMarkLook.pointed} /> : null}
    </>
  )
}

export { ProcessReview }
