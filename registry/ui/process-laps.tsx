"use client"

import { lookOfStep, PageStepSentence, StepLook, StepLookIcon } from "@/components/ui/page-step-sentence"
import { useProcessRecorderLabels } from "@/components/ui/process-recorder-labels"
import { OutcomeKind } from "@/lib/page-step-act"
import { RunStatus, type LapState, type RunState } from "@/lib/page-step-run"
import { problemWords, staysInPlace, type PageStepLabels } from "@/lib/page-step-words"
import { cn } from "@/lib/utils"

const waitingStatuses: readonly RunStatus[] = [RunStatus.stuck, RunStatus.confirming]

/** How a lap is going. One that waits for the person isn't working. */
function lookOfLap(lap: LapState, index: number, { at, status }: RunState): StepLook {
  if (at?.lap === index) return waitingStatuses.includes(status) ? StepLook.partial : StepLook.working
  if (lap.skipped) return StepLook.skipped
  const outcomes = Object.values(lap.outcomes)
  if (outcomes.length === 0) return StepLook.waiting
  const isWhole = outcomes.every(({ kind }) => kind === OutcomeKind.done || kind === OutcomeKind.already)
  return isWhole && outcomes.length === lap.steps.length ? StepLook.done : StepLook.partial
}

function LapSteps({ lap, state }: { lap: LapState; state: RunState }) {
  return (
    <ol className="flex flex-col gap-inline">
      {lap.steps.map((step, index) => {
        const isCurrent = state.at?.step === step.id && !waitingStatuses.includes(state.status)
        return (
          <li key={step.id} className="flex items-start gap-items">
            <span className="flex h-(--type-body-sm-leading) items-center">
              <StepLookIcon look={lookOfStep(lap.outcomes[step.id], isCurrent)} />
            </span>
            <PageStepSentence
              step={step}
              withWhere={!staysInPlace(lap.steps, index) && (!lap.name || lap.name !== step.target.row)}
            />
          </li>
        )
      })}
    </ol>
  )
}

function whyOf(lap: LapState, labels: PageStepLabels) {
  for (const step of lap.steps) {
    const outcome = lap.outcomes[step.id]
    if (outcome?.kind === OutcomeKind.blocked) return problemWords(outcome.problem, step, labels)
  }
  return undefined
}

/** How each row of a run is going: the one at work with its steps, and the ones left out with why. */
function ProcessLaps({ state }: { state: RunState }) {
  const labels = useProcessRecorderLabels()
  const only = state.laps.length === 1 ? state.laps[0] : undefined
  if (only) return <LapSteps lap={only} state={state} />
  return (
    <ol className="flex flex-col gap-items">
      {state.laps.map((lap, index) => {
        const look = lookOfLap(lap, index, state)
        const isCurrent = state.at?.lap === index
        const why = isCurrent ? undefined : whyOf(lap, labels)
        return (
          <li key={lap.name} className="flex flex-col gap-inline">
            <span className="flex items-center gap-items text-body-sm">
              <StepLookIcon look={look} />
              <span className={cn("font-medium", look === StepLook.waiting && "text-muted-foreground")}>
                {lap.name}
              </span>
            </span>
            {isCurrent ? (
              <div className="ps-section">
                <LapSteps lap={lap} state={state} />
              </div>
            ) : null}
            {why === undefined ? null : <p className="ps-section text-caption text-muted-foreground">{why}</p>}
          </li>
        )
      })}
    </ol>
  )
}

export { lookOfLap, ProcessLaps }
