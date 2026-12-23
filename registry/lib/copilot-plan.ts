import type { CopilotInvalid, CopilotProposal } from "@/lib/copilot-check"
import { StepKind, StepValueKind, type Reading } from "@/lib/page-step"
import { Place, readingOf, type Located } from "@/lib/page-step-locate"
import type { RunLap } from "@/lib/page-step-run"
import { same } from "@/lib/page-step-text"
import { sameReading } from "@/lib/page-step-value"

/** A request and the steps proposed for it. */
type CopilotPlan = {
  request: string
  says: string | undefined
  proposals: CopilotProposal[]
}

/**
 * Where a proposal stands against the page now. `after` waits for an earlier step that opens what it's in;
 * `changed`, a person changed the control since, which stays theirs.
 */
const StandingKind = {
  ready: "ready",
  after: "after",
  already: "already",
  changed: "changed",
  missing: "missing",
  covered: "covered",
  ambiguous: "ambiguous",
  invalid: "invalid",
} as const

type Standing =
  | { kind: typeof StandingKind.ready }
  | { kind: typeof StandingKind.after; opener: number }
  | { kind: typeof StandingKind.already | typeof StandingKind.changed; now: Reading }
  | { kind: typeof StandingKind.missing | typeof StandingKind.covered }
  | { kind: typeof StandingKind.ambiguous; count: number }
  | { kind: typeof StandingKind.invalid; invalid: CopilotInvalid }

function openerOf(proposals: readonly CopilotProposal[], at: number) {
  const scope = proposals[at]?.step.target.scope
  return proposals.findLastIndex(
    ({ step }, index) => index < at && step.kind === StepKind.press && !same(step.target.scope, scope),
  )
}

/** What the page allows a proposal now. */
function standingOf(proposals: readonly CopilotProposal[], at: number, located: Located | undefined): Standing {
  const proposal = proposals[at]
  if (proposal?.invalid) return { kind: StandingKind.invalid, invalid: proposal.invalid }
  const isAway = !located || located.place === Place.missing || located.place === Place.moved
  if (!proposal || isAway || located.place === Place.hidden) {
    const opener = openerOf(proposals, at)
    if (opener !== -1) return { kind: StandingKind.after, opener }
    return located?.place === Place.hidden ? { kind: StandingKind.ready } : { kind: StandingKind.missing }
  }
  if (located.place === Place.ambiguous) return { kind: StandingKind.ambiguous, count: located.count }
  if (located.place === Place.covered) return { kind: StandingKind.covered }
  const { step, expected } = proposal
  const now = readingOf(located)
  if (step.kind === StepKind.press || !now) return { kind: StandingKind.ready }
  if (step.value.kind === StepValueKind.fixed && sameReading(now, step.value))
    return { kind: StandingKind.already, now }
  if (expected && !sameReading(now, expected)) return { kind: StandingKind.changed, now }
  return { kind: StandingKind.ready }
}

function change(plan: CopilotPlan, next: (proposal: CopilotProposal, index: number) => Partial<CopilotProposal>) {
  return {
    ...plan,
    proposals: plan.proposals.map((proposal, index) => ({ ...proposal, ...next(proposal, index) })),
  }
}

function indexOf(plan: CopilotPlan, id: string) {
  return plan.proposals.findIndex(({ step }) => step.id === id)
}

/** Leaves a step out, and with it the ones that only exist once it has run. */
function dropStep(plan: CopilotPlan, id: string): CopilotPlan {
  const at = indexOf(plan, id)
  const falls = new Set([at])
  for (const [index, { step }] of plan.proposals.entries()) {
    if (index > at && step.target.scope !== undefined && falls.has(openerOf(plan.proposals, index))) falls.add(index)
  }
  return change(plan, (_, index) => (falls.has(index) ? { dropped: true } : {}))
}

/** Takes a step back, and the ones it needs to exist. */
function restoreStep(plan: CopilotPlan, id: string): CopilotPlan {
  const back = new Set<number>()
  for (let at = indexOf(plan, id); at !== -1;) {
    back.add(at)
    at = plan.proposals[at]?.step.target.scope === undefined ? -1 : openerOf(plan.proposals, at)
  }
  return change(plan, (_, index) => (back.has(index) ? { dropped: false } : {}))
}

/** Gives a step another value, which the person chose. */
function correctStep(plan: CopilotPlan, id: string, value: Reading): CopilotPlan {
  return change(plan, ({ step }) =>
    step.id === id && step.kind === StepKind.set
      ? { step: { ...step, value: { kind: StepValueKind.fixed, ...value } }, invalid: undefined }
      : {},
  )
}

/** Keeps a proposal over a value the person has changed since, now that they've seen both. */
function insistOnStep(plan: CopilotPlan, id: string, now: Reading): CopilotPlan {
  return change(plan, ({ step }) => (step.id === id ? { expected: now } : {}))
}

const runnable: readonly Standing["kind"][] = [StandingKind.ready, StandingKind.after, StandingKind.covered]

/** Whether a proposal runs when the person applies the plan. */
function willRun({ dropped }: CopilotProposal, standing: Standing | undefined) {
  return !dropped && standing !== undefined && runnable.includes(standing.kind)
}

/** The steps to run: what's kept and can be done, each with what its control must still hold. */
function lapOf({ proposals }: CopilotPlan, standings: readonly Standing[]): RunLap {
  const kept = proposals.filter((proposal, index) => willRun(proposal, standings[index]))
  return {
    steps: kept.map(({ step }) => step),
    expected: Object.fromEntries(kept.map(({ step, expected }) => [step.id, expected])),
  }
}

export { correctStep, dropStep, insistOnStep, lapOf, openerOf, restoreStep, standingOf, StandingKind, willRun }
export type { CopilotPlan, Standing }
