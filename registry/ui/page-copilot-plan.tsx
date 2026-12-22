"use client"

import { BookmarkPlusIcon, PauseIcon, PlayIcon, SquareIcon, Undo2Icon } from "lucide-react"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { PageAssistantPanel } from "@/components/ui/page-assistant"
import { PageCopilotBadge } from "@/components/ui/page-copilot-ask"
import { progressWords, undoneTitle, usePageCopilotLabels } from "@/components/ui/page-copilot-labels"
import { CopilotSteps } from "@/components/ui/page-copilot-steps"
import { PageRunQuestion } from "@/components/ui/page-run-question"
import type { PageCopilotControls } from "@/components/ui/use-page-copilot"
import { lapOf, willRun } from "@/lib/copilot-plan"
import { CopilotPhase } from "@/lib/copilot-session"
import type { PageStep } from "@/lib/page-step"
import { RunStatus } from "@/lib/page-step-run"

type CopilotPlanViewProps = {
  copilot: PageCopilotControls
  pointed: string | null
  /** Keeps what ran as a process. `null` when the app keeps none. */
  onSave: (() => Promise<unknown>) | null
  isSaved: boolean
  onShow: (step: PageStep) => void
  onNavigate: ((href: string, event: Event) => void) | undefined
  onClose: (() => void) | undefined
}

const over: readonly RunStatus[] = [RunStatus.done, RunStatus.stopped]

/** The plan in words from the moment it's proposed until it's undone: one list whose lines change, never a new page. */
function CopilotPlanView({ copilot, pointed, onSave, isSaved, onShow, onNavigate, onClose }: CopilotPlanViewProps) {
  const labels = usePageCopilotLabels()
  const { session, state: copilotState, standings, hasLooked, controls } = copilot
  const { run, state, undone, isUndoing, undo } = controls
  const [editing, setEditing] = useState<string | null>(null)
  const { plan } = copilotState
  if (!plan) return null
  const isProposing = copilotState.phase === CopilotPhase.proposing
  const isIdle = state.status === RunStatus.idle
  const isOver = over.includes(state.status)
  const isAsking = state.status === RunStatus.stuck || state.status === RunStatus.confirming
  const isPaused = state.status === RunStatus.paused
  const ready = plan.proposals.filter((proposal, index) => willRun(proposal, standings[index])).length
  const canApply = ready > 0 && hasLooked && !isProposing
  const pauseLabel = isPaused ? labels.resume : labels.pause
  const pauseIcon = isPaused ? <PlayIcon /> : <PauseIcon />
  const toggle = isPaused ? run.resume : run.pause
  const apply = () => {
    setEditing(null)
    void run.start([lapOf(plan, standings)])
  }
  const discard = () => {
    run.reset()
    session.discard()
  }
  const undoButton = (isIcon: boolean) =>
    isIcon ? (
      <Button
        variant="secondary"
        size="icon"
        aria-label={labels.undoMine}
        loading={isUndoing}
        onClick={() => void undo()}
      >
        <Undo2Icon />
      </Button>
    ) : (
      <Button variant="ghost" loading={isUndoing} onClick={() => void undo()}>
        <Undo2Icon />
        {labels.undoMine}
      </Button>
    )
  const footer = () => {
    if (isProposing) {
      return (
        <Button variant="ghost" onClick={session.cancel}>
          {labels.cancel}
        </Button>
      )
    }
    if (isIdle) {
      return (
        <>
          <Button disabled={!canApply} onClick={apply}>
            {labels.apply(ready)}
          </Button>
          <Button variant="ghost" onClick={discard}>
            {labels.notNow}
          </Button>
        </>
      )
    }
    if (isOver) {
      return (
        <>
          <Button onClick={discard}>{labels.finish}</Button>
          {undone === null ? undoButton(false) : null}
          {onSave && undone === null ? (
            <Button variant="ghost" disabled={isSaved} onClick={() => void onSave()}>
              <BookmarkPlusIcon />
              {isSaved ? labels.saved : labels.save}
            </Button>
          ) : null}
        </>
      )
    }
    return (
      <>
        <Button variant="secondary" disabled={state.status !== RunStatus.running && !isPaused} onClick={toggle}>
          {pauseIcon}
          {pauseLabel}
        </Button>
        <Button variant="ghost" onClick={run.stop}>
          <SquareIcon />
          {labels.stop}
        </Button>
      </>
    )
  }
  const strip = () => {
    if (isProposing) return undefined
    if (isIdle) {
      return (
        <Button size="sm" disabled={!canApply} onClick={apply}>
          {labels.applyShort}
        </Button>
      )
    }
    if (isOver) {
      return undone === null ? (
        undoButton(true)
      ) : (
        <Button size="sm" onClick={discard}>
          {labels.finish}
        </Button>
      )
    }
    return (
      <Button variant="secondary" size="icon" aria-label={pauseLabel} onClick={toggle}>
        {pauseIcon}
      </Button>
    )
  }
  const title = () => {
    if (isProposing) return labels.proposing
    if (isIdle) return labels.proposed(ready)
    return undone === null ? progressWords(state, labels) : undoneTitle(undone, labels)
  }
  return (
    <PageAssistantPanel
      label={labels.plan}
      mark={<PageCopilotBadge />}
      title={<output>{title()}</output>}
      description={plan.request}
      folded={!isAsking}
      phase={isIdle || isOver || isAsking ? state.status : RunStatus.running}
      stripAction={strip()}
      footer={footer()}
      onClose={onClose}
    >
      <div className="flex flex-col gap-group" aria-busy={isProposing || undefined}>
        <PageRunQuestion run={run} state={state} onNavigate={onNavigate} />
        {isIdle && plan.says !== undefined ? <p className="text-caption text-muted-foreground">{plan.says}</p> : null}
        <CopilotSteps
          proposals={plan.proposals}
          standings={standings}
          state={state}
          undone={undone}
          session={session}
          isEditable={isIdle && !isProposing}
          editing={editing}
          pointed={pointed}
          onEdit={setEditing}
          onShow={onShow}
        />
      </div>
    </PageAssistantPanel>
  )
}

export { CopilotPlanView }
