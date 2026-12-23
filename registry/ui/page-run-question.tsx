"use client"

import { HandIcon, TriangleAlertIcon } from "lucide-react"
import { useId, useRef, type ReactNode } from "react"

import { Button } from "@/components/ui/button"
import { ButtonLink } from "@/components/ui/button-link"
import { ControlMarkLook, ControlMarks } from "@/components/ui/control-mark"
import { usePageAssistantLabels } from "@/components/ui/page-assistant-labels"
import { useArrival, useQuestionFocus } from "@/components/ui/use-page-assistant"
import type { PageStep } from "@/lib/page-step"
import { ProblemKind, type StepProblem } from "@/lib/page-step-act"
import { RunAnswer, RunStatus, type PageRun, type RunState } from "@/lib/page-step-run"
import { problemWords } from "@/lib/page-step-words"
import { cn } from "@/lib/utils"
import type { Tone } from "@/lib/tone"

type AssistantQuestionProps = {
  tone: typeof Tone.warning | typeof Tone.destructive
  icon: ReactNode
  title: string
  text: string
  children: ReactNode
}

const toneClassNames = {
  warning: "border-warning-border bg-warning-soft text-warning-soft-foreground",
  destructive: "border-destructive-border bg-destructive-soft text-destructive-soft-foreground",
} as const

function AssistantQuestion({ tone, icon, title, text, children }: AssistantQuestionProps) {
  const ref = useRef<HTMLDivElement>(null)
  const words = useId()
  useQuestionFocus(ref, `${title}. ${text}`)
  return (
    <div
      ref={ref}
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a question with its answers, not a form section: a fieldset would add form semantics
      role="group"
      aria-label={title}
      aria-describedby={words}
      data-slot="page-run-question"
      className={cn("flex flex-col gap-items rounded-lg border px-group py-items", toneClassNames[tone])}
    >
      <div className="flex gap-items [&_svg]:mt-px [&_svg]:size-4 [&_svg]:shrink-0">
        {icon}
        <div className="min-w-0 text-body-sm">
          <p className="font-semibold">{title}</p>
          <p id={words} className="wrap-break-word">
            {text}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-items text-foreground">{children}</div>
    </div>
  )
}

type ProblemAnswerProps = {
  problem: StepProblem
  onAnswer: (answer: RunAnswer) => void
  onNavigate: ((href: string, event: Event) => void) | undefined
}

function ProblemAnswer({ problem, onAnswer, onNavigate }: ProblemAnswerProps) {
  const labels = usePageAssistantLabels()
  const page = problem.kind === ProblemKind.elsewhere ? problem.page : undefined
  useArrival(page?.path, () => {
    onAnswer(RunAnswer.retry)
  })
  if (page) {
    return (
      <ButtonLink href={page.path} size="sm" {...(onNavigate ? { onNavigate } : {})}>
        {labels.goToPage(page.title)}
      </ButtonLink>
    )
  }
  if (problem.kind !== ProblemKind.moved) return null
  return (
    <Button
      size="sm"
      onClick={() => {
        onAnswer(RunAnswer.useMoved)
      }}
    >
      {labels.useMoved}
    </Button>
  )
}

type PageRunQuestionProps = {
  run: Pick<PageRun, "answer">
  state: RunState
  /** Follows a link to another screen with the app's router. Without it the browser does, which ends the run. */
  onNavigate?: ((href: string, event: Event) => void) | undefined
}

function stepAt({ at, laps }: RunState): PageStep | undefined {
  return at ? laps[at.lap]?.steps.find(({ id }) => id === at.step) : undefined
}

/** What a run needs from a person: a yes for a step only they may decide, or what to do with one that can't run. */
function PageRunQuestion({ run, state, onNavigate }: PageRunQuestionProps) {
  const labels = usePageAssistantLabels()
  const { status, confirming, problem, at, laps } = state
  if (status === RunStatus.confirming && confirming !== null) {
    return (
      <AssistantQuestion tone="destructive" icon={<HandIcon />} title={labels.yours} text={confirming}>
        <Button
          variant="destructive"
          size="sm"
          data-agent-confirm={confirming}
          onClick={() => {
            run.answer(RunAnswer.yes)
          }}
        >
          {labels.yes}
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            run.answer(RunAnswer.no)
          }}
        >
          {labels.no}
        </Button>
      </AssistantQuestion>
    )
  }
  const step = stepAt(state)
  if (status !== RunStatus.stuck || !problem || !step) return null
  const row = at ? laps[at.lap]?.name : undefined
  const skipsRow = laps.length > 1 && row !== undefined
  const hasOwnAnswer = problem.kind === ProblemKind.moved || problem.kind === ProblemKind.elsewhere
  return (
    <AssistantQuestion
      tone="warning"
      icon={<TriangleAlertIcon />}
      title={labels.stoppedAt(row)}
      text={problemWords(problem, step, labels)}
    >
      <ProblemAnswer problem={problem} onAnswer={run.answer} onNavigate={onNavigate} />
      <Button
        variant={hasOwnAnswer ? "outline" : "default"}
        size="sm"
        onClick={() => {
          run.answer(skipsRow ? RunAnswer.skipLap : RunAnswer.skipStep)
        }}
      >
        {skipsRow ? labels.skipRow : labels.skipStep}
      </Button>
      {hasOwnAnswer ? null : (
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            run.answer(RunAnswer.retry)
          }}
        >
          {problem.kind === ProblemKind.stale ? labels.overwrite : labels.retry}
        </Button>
      )}
    </AssistantQuestion>
  )
}

function lookOfRun({ status }: RunState): ControlMarkLook {
  if (status === RunStatus.stuck) return ControlMarkLook.stopped
  return status === RunStatus.confirming ? ControlMarkLook.danger : ControlMarkLook.working
}

/** Points at the control a run is on, or at the one it asks about. */
function PageRunMark({ state }: { state: RunState }) {
  const step = stepAt(state)
  if (!step) return null
  const target = state.problem?.kind === ProblemKind.moved ? state.problem.target : step.target
  return <ControlMarks key={step.id} targets={[target]} look={lookOfRun(state)} />
}

export { PageRunMark, PageRunQuestion }
export type { PageRunQuestionProps }
