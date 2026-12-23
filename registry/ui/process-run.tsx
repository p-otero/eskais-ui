"use client"

import { PauseIcon, PlayIcon, SquareIcon, Undo2Icon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { PageAssistantPanel } from "@/components/ui/page-assistant"
import { PageRunMark, PageRunQuestion, type PageRunQuestionProps } from "@/components/ui/page-run-question"
import { StepLook } from "@/components/ui/page-step-sentence"
import { lookOfLap, ProcessLaps } from "@/components/ui/process-laps"
import { RecorderLamp } from "@/components/ui/process-recorder-lamp"
import { useProcessRecorderLabels, type ProcessRecorderLabels } from "@/components/ui/process-recorder-labels"
import { Progress, ProgressTrack } from "@/components/ui/progress"
import type { PageRunControls } from "@/components/ui/use-page-run"
import { isSecret, StepKind } from "@/lib/page-step"
import { OutcomeKind, type UndoneStep } from "@/lib/page-step-act"
import { RunStatus, worthTelling, type RunState } from "@/lib/page-step-run"
import { plainSentence, undoneWords } from "@/lib/page-step-words"
import type { ProcessSession } from "@/lib/process-session"

function isOver({ status }: RunState) {
  return status === RunStatus.done || status === RunStatus.stopped
}

function summaryOf(state: RunState, { status: words }: ProcessRecorderLabels) {
  const { laps, status, at } = state
  const done = laps.filter((lap, index) => lookOfLap(lap, index, state) === StepLook.done).length
  if (status === RunStatus.paused) return words.paused
  if (laps.length > 1) return isOver(state) ? words.rows(done, laps.length) : words.row((at?.lap ?? 0) + 1, laps.length)
  if (status === RunStatus.stopped) return words.stopped
  if (!isOver(state)) return words.running
  return done === 1 ? words.done : words.unfinished
}

function progressOf({ laps }: RunState) {
  const total = laps.reduce((sum, lap) => sum + lap.steps.length, 0)
  const passed = laps.reduce((sum, lap) => sum + (lap.skipped ? lap.steps.length : Object.keys(lap.outcomes).length), 0)
  return { total, passed }
}

function hasUndo({ laps }: RunState) {
  return laps.some(({ steps, outcomes }) =>
    steps.some((step) => step.kind === StepKind.set && !isSecret(step) && outcomes[step.id]?.kind === OutcomeKind.done),
  )
}

function UndoneList({ undone }: { undone: readonly UndoneStep[] }) {
  const labels = useProcessRecorderLabels()
  return (
    <ul aria-label={labels.undoneList} className="flex flex-col gap-inline border-t pt-group text-body-sm">
      {worthTelling(undone).map((each) => (
        <li key={`${each.step.id} ${each.step.target.row ?? ""} ${each.step.target.scope ?? ""}`}>
          {plainSentence(each.step, labels)}: <span className="text-muted-foreground">{undoneWords(each, labels)}</span>
        </li>
      ))}
    </ul>
  )
}

type ProcessRunProps = Pick<PageRunQuestionProps, "onNavigate"> & {
  name: string
  controls: PageRunControls
  session: ProcessSession
}

/** A process at work: where it is, what it asks, and at the end what it did and what it couldn't. */
function ProcessRun({ name, controls: { run, state, undone, isUndoing, undo }, session, onNavigate }: ProcessRunProps) {
  const labels = useProcessRecorderLabels()
  const { status } = state
  const isPaused = status === RunStatus.paused
  const { total, passed } = progressOf(state)
  const pauseLabel = isPaused ? labels.resume : labels.pause
  const togglePause = isPaused ? run.resume : run.pause
  const pauseIcon = isPaused ? <PlayIcon /> : <PauseIcon />
  const canUndo = hasUndo(state)
  return (
    <>
      <PageAssistantPanel
        label={labels.running}
        mark={<RecorderLamp />}
        title={name}
        description={<output>{summaryOf(state, labels)}</output>}
        folded={status === RunStatus.running || isPaused}
        stripAction={
          isOver(state) ? undefined : (
            <Button variant="secondary" size="icon" aria-label={pauseLabel} onClick={togglePause}>
              {pauseIcon}
            </Button>
          )
        }
        footer={
          isOver(state) ? (
            <>
              <Button onClick={session.toList}>{labels.finished}</Button>
              {undone === null && canUndo ? (
                <Button
                  variant="ghost"
                  loading={isUndoing}
                  onClick={() => {
                    void undo()
                  }}
                >
                  <Undo2Icon />
                  {labels.undo}
                </Button>
              ) : null}
            </>
          ) : (
            <>
              <Button variant="secondary" disabled={status !== RunStatus.running && !isPaused} onClick={togglePause}>
                {pauseIcon}
                {pauseLabel}
              </Button>
              <Button variant="ghost" onClick={run.stop}>
                <SquareIcon className="fill-current" />
                {labels.stop}
              </Button>
            </>
          )
        }
      >
        <div className="flex flex-col gap-group">
          {isOver(state) ? null : (
            <Progress aria-label={labels.progress} value={passed} max={total}>
              <ProgressTrack />
            </Progress>
          )}
          <PageRunQuestion run={run} state={state} onNavigate={onNavigate} />
          <ProcessLaps state={state} />
          {isOver(state) && !canUndo ? (
            <p className="text-caption text-muted-foreground">{labels.nothingToUndo}</p>
          ) : null}
          {undone === null ? null : <UndoneList undone={undone} />}
        </div>
      </PageAssistantPanel>
      <PageRunMark state={state} />
    </>
  )
}

export { ProcessRun }
