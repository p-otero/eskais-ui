"use client"

import { createParts } from "@ui-sdk/react/primitive"
import { useMemo, useState } from "react"

import { PageAssistant } from "@/components/ui/page-assistant"
import { CopilotAsk } from "@/components/ui/page-copilot-ask"
import {
  copilotLabels,
  PageCopilotLabelsContext,
  standingWords,
  type PageCopilotLabelOverrides,
} from "@/components/ui/page-copilot-labels"
import { ProposalMarks } from "@/components/ui/page-copilot-marks"
import { CopilotPlanView } from "@/components/ui/page-copilot-plan"
import { pageCopilot } from "@/components/ui/page-copilot-primitive"
import { frameOf, scrollToControl } from "@/components/ui/use-control-mark"
import { usePageCopilot, usePointing } from "@/components/ui/use-page-copilot"
import type { ProposeSteps } from "@/lib/copilot-answer"
import type { CopilotProposal } from "@/lib/copilot-check"
import type { PageStep } from "@/lib/page-step"
import { OutcomeKind } from "@/lib/page-step-act"
import { elementOfLocated, type Located } from "@/lib/page-step-locate"
import { currentPage } from "@/lib/page-step-location"
import type { RunState } from "@/lib/page-step-run"
import { plainSentence } from "@/lib/page-step-words"

const { Root } = createParts(pageCopilot, { root: "div" })

/** What a run did, to keep and repeat: a name and the steps that ran. */
type CopilotProcess = { name: string; steps: PageStep[] }

type PageCopilotProps = {
  /**
   * Turns a request and the page into steps: a call to your server, which asks the model there, or a local model. It
   * may return the answer, a promise of it, or stream it as an async iterable.
   */
  propose: ProposeSteps
  /** Requests to offer before the person writes their own. */
  examples?: readonly string[]
  /** Keeps what a run did as a process, as the recorder keeps its own. Without it there is nothing to save. */
  onSave?: (process: CopilotProcess) => unknown
  labels?: PageCopilotLabelOverrides
  /** Follows a link to another screen with the app's router. Without it the browser loads the page. */
  onNavigate?: (href: string, event: Event) => void
  /** Shows a button that closes the panel. */
  onClose?: () => void
}

const noExamples: readonly string[] = []
const noProposals: readonly CopilotProposal[] = []

function elementAt(located: readonly Located[], index: number) {
  const at = located[index]
  return frameOf(at && elementOfLocated(at))
}

function ranSteps({ laps }: RunState): PageStep[] {
  const page = currentPage()
  return (laps[0]?.steps ?? []).flatMap((step) => {
    const outcome = laps[0]?.outcomes[step.id]
    const ran = outcome?.kind === OutcomeKind.done || outcome?.kind === OutcomeKind.already
    return ran ? [{ ...step, page }] : []
  })
}

/**
 * Takes a request in words and proposes steps on the page's own controls, each marked on its control and listed in
 * the panel. The person drops, corrects or applies them; nothing changes before. Render it once, in the layout.
 */
function PageCopilot({ propose, examples = noExamples, onSave, labels, onNavigate, onClose }: PageCopilotProps) {
  const words = useMemo(() => copilotLabels(labels), [labels])
  const copilot = usePageCopilot(propose)
  const { session, state, standings, located, controls } = copilot
  const { run, state: runState, undone, undo } = controls
  const proposals = state.plan?.proposals ?? noProposals
  const pointed = usePointing(
    proposals.flatMap(({ step }, index) => {
      const element = elementAt(located, index)
      return element ? [{ id: step.id, element }] : []
    }),
  )
  const [savedRun, setSavedRun] = useState<RunState | null>(null)
  const save = onSave
    ? async (name?: string) => {
        const ran = runState
        await onSave({ name: name ?? state.request, steps: ranSteps(ran) })
        setSavedRun(ran)
      }
    : null
  const show = ({ id }: PageStep) => {
    const element = elementAt(
      located,
      proposals.findIndex(({ step }) => step.id === id),
    )
    if (element) scrollToControl(element)
  }
  const steps = proposals.map(({ step }, index) => {
    const standing = standings[index]
    const note = standing && standingWords(standing, words)
    return `${String(index + 1)}. ${plainSentence(step, words)}${note === undefined ? "" : ` (${note})`}`
  })
  return (
    <PageAssistant labels={words}>
      <PageCopilotLabelsContext value={words}>
        <Root
          aria-label={words.copilot}
          session={session}
          ask={copilot.ask}
          run={run}
          undo={undo}
          save={save}
          standings={standings}
          explain={(standing) => standingWords(standing, words)}
          phase={state.phase}
          request={state.request}
          steps={steps}
          status={runState.status}
          question={runState.confirming}
        >
          {state.plan ? (
            <CopilotPlanView
              copilot={copilot}
              pointed={pointed}
              onSave={save}
              isSaved={savedRun === runState}
              onShow={show}
              onNavigate={onNavigate}
              onClose={onClose}
            />
          ) : (
            <CopilotAsk session={session} onAsk={copilot.ask} state={state} examples={examples} onClose={onClose} />
          )}
          {state.plan && undone === null ? (
            <ProposalMarks
              proposals={proposals}
              standings={standings}
              located={located}
              state={runState}
              pointed={pointed}
            />
          ) : null}
        </Root>
      </PageCopilotLabelsContext>
    </PageAssistant>
  )
}

export { PageCopilot }
export type { CopilotProcess, PageCopilotProps }
