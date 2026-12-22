"use client"

import { ArrowRightIcon, MousePointerClickIcon } from "lucide-react"
import { memo, useMemo } from "react"

import { ControlMarkLook, ControlRing } from "@/components/ui/control-mark"
import { usePageCopilotLabels } from "@/components/ui/page-copilot-labels"
import { frameOf, useAnchorName, useOutlineMark } from "@/components/ui/use-control-mark"
import { useDescription } from "@/components/ui/use-page-copilot"
import type { CopilotProposal } from "@/lib/copilot-check"
import { StandingKind, type Standing } from "@/lib/copilot-plan"
import { StepKind, type PageStep } from "@/lib/page-step"
import { OutcomeKind } from "@/lib/page-step-act"
import { elementOfLocated, type Located } from "@/lib/page-step-locate"
import { RunStatus, type RunState } from "@/lib/page-step-run"
import { plainSentence, readingWords } from "@/lib/page-step-words"
import { cssVars } from "@/lib/utils"
import { StepValueKind } from "@/lib/page-step"

const pending: readonly ControlMarkLook[] = [ControlMarkLook.proposed, ControlMarkLook.working, ControlMarkLook.danger]

function tagPlace(element: HTMLElement, { kind, target }: PageStep) {
  if (kind === StepKind.press) return "edge"
  if (target.row) return "side"
  return element.getAttribute("aria-checked") === null && !element.querySelector("[aria-checked]") ? "edge" : "above"
}

function ProposalTag({ step }: { step: PageStep }) {
  const labels = usePageCopilotLabels()
  if (step.kind === StepKind.press) return <MousePointerClickIcon className="size-3.5" />
  if (step.value.kind !== StepValueKind.fixed) return null
  return (
    <>
      <ArrowRightIcon className="size-3 shrink-0 rtl:-scale-x-100" strokeWidth={2.5} />
      {readingWords(step.value, labels)}
    </>
  )
}

type ProposalMarkProps = { element: HTMLElement; step: PageStep; look: ControlMarkLook; isPointed: boolean }

const ProposalMark = memo(function ProposalMark({ element, step, look, isPointed }: ProposalMarkProps) {
  const labels = usePageCopilotLabels()
  const isPending = pending.includes(look)
  useDescription(element, isPending ? labels.proposal(plainSentence(step, labels)) : undefined)
  const anchor = useAnchorName(element)
  const style = useMemo(() => cssVars({ "--mark": anchor }), [anchor])
  return (
    <>
      <ControlRing
        element={element}
        anchor={anchor}
        look={isPointed && look === ControlMarkLook.proposed ? ControlMarkLook.pointed : look}
      />
      {isPending ? (
        <span
          aria-hidden
          data-slot="page-copilot-tag"
          data-look={look}
          data-at={tagPlace(element, step)}
          data-pointed={isPointed ? "" : undefined}
          style={style}
          className="flex items-center gap-inline rounded-full border px-inset-chip text-caption font-semibold whitespace-nowrap tabular-nums"
        >
          <ProposalTag step={step} />
        </span>
      ) : null}
    </>
  )
})

const ProposalOutline = memo(function ProposalOutline({ element, step, look }: Omit<ProposalMarkProps, "isPointed">) {
  const labels = usePageCopilotLabels()
  useOutlineMark(element, look)
  useDescription(element, pending.includes(look) ? labels.proposal(plainSentence(step, labels)) : undefined)
  return null
})

function lookOfRun({ status }: RunState) {
  if (status === RunStatus.stuck) return ControlMarkLook.stopped
  return status === RunStatus.confirming ? ControlMarkLook.danger : ControlMarkLook.working
}

function lookOf({ step, dropped, invalid }: CopilotProposal, standing: Standing | undefined, state: RunState) {
  if (state.at?.step === step.id) return lookOfRun(state)
  const outcome = state.laps[0]?.outcomes[step.id]
  if (outcome?.kind === OutcomeKind.done) return step.kind === StepKind.set ? ControlMarkLook.done : null
  if (outcome?.kind === OutcomeKind.blocked) return ControlMarkLook.stopped
  const isOver = state.status === RunStatus.done || state.status === RunStatus.stopped
  if (outcome || isOver || dropped || invalid) return null
  if (standing?.kind === StandingKind.changed) return ControlMarkLook.stopped
  if (standing?.kind !== StandingKind.ready) return null
  return step.confirm === undefined ? ControlMarkLook.proposed : ControlMarkLook.danger
}

// Perf: Chrome resolves every anchor again on each layout of the page. A plan of a few steps draws each with its tag
// above the page; a longer one draws outlines, with the ring and tag only on the step the person points at or that runs.
const mostTags = 8

type ProposalMarksProps = {
  proposals: readonly CopilotProposal[]
  standings: readonly Standing[]
  located: readonly Located[]
  state: RunState
  pointed: string | null
}

/** Every proposal whose control is on the page, each on its control. */
function ProposalMarks({ proposals, standings, located, state, pointed }: ProposalMarksProps) {
  const isLong = proposals.length > mostTags
  return proposals.map((proposal, index) => {
    const { step } = proposal
    const element = frameOf(located[index] && elementOfLocated(located[index]))
    const look = lookOf(proposal, standings[index], state)
    if (!element || look === null) return null
    const isPointed = pointed === step.id
    if (isLong && !isPointed && state.at?.step !== step.id) {
      return <ProposalOutline key={step.id} element={element} step={step} look={look} />
    }
    return <ProposalMark key={step.id} element={element} step={step} look={look} isPointed={isPointed} />
  })
}

export { ProposalMarks }
