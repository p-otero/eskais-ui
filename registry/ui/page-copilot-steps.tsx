"use client"

import { Button as PlainButton } from "@ui-sdk/react/button"
import { HandIcon, PencilIcon, Undo2Icon, XIcon } from "lucide-react"
import type { ReactNode } from "react"

import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import {
  outcomeWords,
  standingWords,
  undoneNote,
  usePageCopilotLabels,
  type PageCopilotLabels,
} from "@/components/ui/page-copilot-labels"
import { lookOfStep, PageStepSentence, StepLookIcon } from "@/components/ui/page-step-sentence"
import { PageStepInput } from "@/components/ui/page-step-input"
import type { CopilotProposal } from "@/lib/copilot-check"
import { StandingKind, type Standing } from "@/lib/copilot-plan"
import type { CopilotSession } from "@/lib/copilot-session"
import { correctStep, dropStep, insistOnStep, restoreStep } from "@/lib/copilot-plan"
import { StepKind, StepValueKind, type PageStep } from "@/lib/page-step"
import { UndoKind, type UndoneStep } from "@/lib/page-step-act"
import { RunStatus, type RunState } from "@/lib/page-step-run"
import { plainSentence, shortLabel, staysInPlace } from "@/lib/page-step-words"
import { cn } from "@/lib/utils"
import { CopilotInvalidKind } from "@/lib/copilot-check"

type StepLineProps = {
  step: PageStep
  icon: ReactNode
  withWhere: boolean
  isPointed: boolean
  isFaded: boolean
  note?: string | undefined
  warns?: boolean
  onShow: (step: PageStep) => void
  /** Its buttons, at the end of the line. */
  actions?: ReactNode
  /** What goes under its words, like a field to correct its value. */
  children?: ReactNode
}

function StepLine({
  step,
  icon,
  withWhere,
  isPointed,
  isFaded,
  note,
  warns = false,
  onShow,
  actions,
  children,
}: StepLineProps) {
  return (
    <li
      data-slot="page-copilot-step"
      data-step={step.id}
      data-pointed={isPointed ? "" : undefined}
      className="-mx-inline flex items-start gap-items rounded-md px-inline py-inline transition-colors duration-micro data-pointed:item-highlight"
    >
      <span className="flex h-(--type-body-sm-leading) w-4 shrink-0 items-center justify-center text-caption text-muted-foreground tabular-nums">
        {icon}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-inline">
        <PlainButton
          className={cn(
            "rounded-sm text-start outline-none focus-visible:ring-2 focus-visible:ring-ring",
            isFaded && "line-through opacity-60",
          )}
          onClick={() => {
            onShow(step)
          }}
        >
          <PageStepSentence step={step} withWhere={withWhere} />
        </PlainButton>
        {note === undefined ? null : (
          <p className={cn("text-caption", warns ? "text-warning-soft-foreground" : "text-muted-foreground")}>{note}</p>
        )}
        {children}
      </div>
      {actions}
    </li>
  )
}

type LineActionsProps = { step: PageStep; isDropped: boolean; isEditing: boolean; session: CopilotSession }

function LineActions({
  step,
  isDropped,
  isEditing,
  session,
  onEdit,
}: LineActionsProps & { onEdit: (id: string | null) => void }) {
  const labels = usePageCopilotLabels()
  const words = plainSentence(step, labels)
  if (isDropped) {
    return (
      <Button
        variant="ghost"
        size="icon"
        aria-label={labels.restore(words)}
        onClick={() => {
          session.edit((plan) => restoreStep(plan, step.id))
        }}
      >
        <Undo2Icon />
      </Button>
    )
  }
  return (
    <span className="flex">
      {step.kind === StepKind.set ? (
        <Button
          variant="ghost"
          size="icon"
          aria-label={labels.correct(words)}
          aria-expanded={isEditing}
          onClick={() => {
            onEdit(isEditing ? null : step.id)
          }}
        >
          <PencilIcon />
        </Button>
      ) : null}
      <Button
        variant="ghost"
        size="icon"
        aria-label={labels.drop(words)}
        onClick={() => {
          onEdit(null)
          session.edit((plan) => dropStep(plan, step.id))
        }}
      >
        <XIcon />
      </Button>
    </span>
  )
}

function LineEditor({ step, session }: { step: PageStep; session: CopilotSession }) {
  const labels = usePageCopilotLabels()
  if (step.kind !== StepKind.set || step.value.kind !== StepValueKind.fixed) return null
  return (
    <div className="py-inline">
      <PageStepInput
        label={labels.valueOf(plainSentence(step, labels))}
        value={step.value}
        component={step.target.component}
        options={step.options}
        onValueChange={(value) => {
          session.edit((plan) => correctStep(plan, step.id, value))
        }}
      />
    </div>
  )
}

type CopilotStepsProps = {
  proposals: readonly CopilotProposal[]
  standings: readonly Standing[]
  state: RunState
  undone: readonly UndoneStep[] | null
  session: CopilotSession
  isEditable: boolean
  editing: string | null
  pointed: string | null
  onEdit: (id: string | null) => void
  onShow: (step: PageStep) => void
}

function openerAt(standings: readonly Standing[], index: number) {
  const standing = standings[index]
  return standing?.kind === StandingKind.after ? standing.opener : undefined
}

function LineIcon({ step, state, undone }: { step: PageStep } & Pick<CopilotStepsProps, "state" | "undone">) {
  const labels = usePageCopilotLabels()
  const isCurrent = state.at?.step === step.id
  if (isCurrent && state.status === RunStatus.confirming) {
    return <Icon icon={HandIcon} label={labels.waitsForYou} className="size-4 text-destructive" />
  }
  const isRestored = undone?.some((each) => each.step.id === step.id && each.kind === UndoKind.restored)
  if (isRestored) return <Icon icon={Undo2Icon} label={labels.putBack} className="size-4 text-muted-foreground" />
  return <StepLookIcon look={lookOfStep(state.laps[0]?.outcomes[step.id], isCurrent)} />
}

function noteOf(
  proposal: CopilotProposal,
  standing: Standing,
  { state, undone, isEditable }: Pick<CopilotStepsProps, "state" | "undone" | "isEditable">,
  labels: PageCopilotLabels,
) {
  const { step } = proposal
  const outcome = state.laps[0]?.outcomes[step.id]
  const ran = outcome && state.at?.step !== step.id ? outcomeWords(step, outcome, labels) : undefined
  if (undone && outcome) return undoneNote(undone, step, labels) ?? ran
  if (ran !== undefined) return ran
  return isEditable && !proposal.dropped ? standingWords(standing, labels) : undefined
}

/** The proposals in order, and what each did once the plan runs. Steps that wait for a dialog say so once, above. */
function CopilotSteps(props: CopilotStepsProps) {
  const { proposals, standings, state, undone, session, isEditable, editing, pointed, onEdit, onShow } = props
  const labels = usePageCopilotLabels()
  const steps = proposals.map(({ step }) => step)
  const isIdle = state.status === RunStatus.idle
  const lap = state.laps[0]
  return (
    <ol aria-label={labels.steps} className="flex flex-col gap-inline">
      {proposals.map((proposal, index) => {
        const { step, dropped, invalid } = proposal
        const standing = standings[index] ?? { kind: StandingKind.ready }
        const opener = openerAt(standings, index)
        const opening = opener !== undefined && opener !== openerAt(standings, index - 1) ? steps[opener] : undefined
        const isSkipped = !isIdle && lap !== undefined && !lap.steps.some(({ id }) => id === step.id)
        const canFix =
          invalid === undefined || (step.kind === StepKind.set && invalid.kind === CopilotInvalidKind.wrongValue)
        return [
          isIdle && opening ? (
            <li key={`before ${step.id}`} className="pt-items text-caption text-muted-foreground">
              {labels.waitsFor(labels.control(shortLabel(opening.target)))}
            </li>
          ) : null,
          <StepLine
            key={step.id}
            step={step}
            icon={isIdle || isSkipped ? index + 1 : <LineIcon step={step} state={state} undone={undone} />}
            withWhere={!staysInPlace(steps, index)}
            isPointed={pointed === step.id}
            isFaded={dropped || isSkipped || invalid !== undefined}
            note={noteOf(proposal, standing, props, labels)}
            warns={standing.kind !== StandingKind.already && undone === null}
            onShow={onShow}
            actions={
              isEditable && canFix ? (
                <LineActions
                  step={step}
                  isDropped={dropped}
                  isEditing={editing === step.id}
                  session={session}
                  onEdit={onEdit}
                />
              ) : null
            }
          >
            {isEditable && editing === step.id && !dropped ? <LineEditor step={step} session={session} /> : null}
            {isEditable && !dropped && standing.kind === StandingKind.changed ? (
              <div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    session.edit((plan) => insistOnStep(plan, step.id, standing.now))
                  }}
                >
                  {labels.insist}
                </Button>
              </div>
            ) : null}
          </StepLine>,
        ]
      })}
    </ol>
  )
}

export { CopilotSteps }
export type { CopilotStepsProps }
