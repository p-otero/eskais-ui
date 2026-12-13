import { isString } from "../core/guards.ts"
import {
  AgentRefusalKind,
  agentRefusalOf,
  refusalMismatches,
  type AgentRefusal,
  type AgentRefusalMatch,
} from "./agent-refusal.ts"

/** One step an agent asks for: a component by ref or name, one of its actions, and the action's arguments. */
export type AgentStep = { ref: string; action: string; args?: unknown[] }

/** A failed step, as the bridge reports it. */
export type AgentStepFailure = { step?: number | undefined; message: string }

/** What `act` resolves with: UI SDK's result, of which the helpers read `ok` and `error`. */
export type AgentActResult = {
  ok: boolean
  error?: AgentStepFailure | undefined
  steps?: readonly unknown[] | undefined
  values?: Readonly<Record<string, unknown>> | undefined
}

/** A component in the agent's snapshot. */
export type AgentEntry = {
  ref: string
  component: string
  label?: string | undefined
  actions: readonly string[]
  /** The sentence of a `data-agent-confirm` mark: a step on it waits for a person. */
  confirm?: string | undefined
  offPage?: boolean | undefined
  disabled?: boolean | undefined
}

/**
 * What the helpers drive: the bridge from `createAgent()` (`@ui-sdk/react/agent`) in a Vitest test, or `pageAgent(page)`
 * in a Playwright one.
 */
export type AgentDriver = {
  act: (input: { steps: AgentStep[] }) => Promise<AgentActResult>
  snapshot: () => readonly AgentEntry[] | Promise<readonly AgentEntry[]>
}

/** One step, or several run in order; a later step doesn't run once one fails. */
export type AgentSteps = AgentStep | readonly AgentStep[]

/** Thrown by a helper whose expectation failed; Vitest and Playwright report it as a failed test. */
export class AgentExpectationError extends Error {
  override name = "AgentExpectationError"
  readonly result: AgentActResult | undefined

  constructor(message: string, result?: AgentActResult) {
    super(message)
    this.result = result
  }
}

const isStepList = (steps: AgentSteps): steps is readonly AgentStep[] => Array.isArray(steps)

const listOf = (steps: AgentSteps): AgentStep[] => (isStepList(steps) ? [...steps] : [steps])

const describeStep = ({ ref, action, args }: AgentStep) =>
  `${action} on "${ref}"${args && args.length > 0 ? ` with ${JSON.stringify(args)}` : ""}`

const describeSteps = (steps: AgentSteps) => listOf(steps).map(describeStep).join(", then ")

const failureText = (result: AgentActResult) =>
  `step ${String(result.error?.step ?? "?")} failed: ${result.error?.message ?? "no message"}`

/** Runs `steps` as an agent's `act` call does and returns the bridge's result, whatever it is. */
export function runAgentSteps(agent: AgentDriver, steps: AgentSteps): Promise<AgentActResult> {
  return agent.act({
    steps: listOf(steps).map((step) => ({ ...step, ...(step.args ? { args: [...step.args] } : {}) })),
  })
}

/** Runs `steps` and throws unless every one ran. Resolves with the result, whose `values` say what changed. */
export async function expectAgentAllowed(agent: AgentDriver, steps: AgentSteps): Promise<AgentActResult> {
  const result = await runAgentSteps(agent, steps)
  if (!result.ok)
    throw new AgentExpectationError(
      `Expected an agent to be allowed ${describeSteps(steps)}, but ${failureText(result)}`,
      result,
    )
  return result
}

/**
 * Runs `steps` and throws unless one is refused: by the app (`refused`), by its state (`unavailable`), by the bridge's
 * `allow` (`disallowed`), or because it waits for a person. A step that fails for another reason, like a label that names
 * nothing, doesn't count. `match` checks the action, the code (or kind) and words of the reason. Resolves with the
 * refusal.
 */
export async function expectAgentRefused(
  agent: AgentDriver,
  steps: AgentSteps,
  match: AgentRefusalMatch = {},
): Promise<AgentRefusal> {
  const result = await runAgentSteps(agent, steps)
  const asked = describeSteps(steps)
  if (result.ok) throw new AgentExpectationError(`Expected ${asked} to be refused, but every step ran`, result)
  const refusal = agentRefusalOf(result.error)
  if (!refusal)
    throw new AgentExpectationError(
      `Expected ${asked} to be refused, but ${failureText(result)} without a refusal`,
      result,
    )
  const problems = refusalMismatches(refusal, match)
  if (problems.length > 0)
    throw new AgentExpectationError(
      `${asked} was refused, but ${problems.join("; ")}. The bridge said: ${refusal.message}`,
      result,
    )
  return refusal
}

/** Which entries `readAgentSnapshot` keeps. */
export type AgentSnapshotOptions = {
  /** Keep the components that left the page, which the bridge remembers. */
  readonly offPage?: boolean
}

// Spec: UI SDK ends a snapshot past 100 components with `{ component: "more" }`, which only says how many `query` finds.
const MoreEntry = "more"

/** The components an agent sees, without the closing `more` entry and, unless asked, those that left the page. */
export async function readAgentSnapshot(agent: AgentDriver, options: AgentSnapshotOptions = {}): Promise<AgentEntry[]> {
  const entries = await agent.snapshot()
  return entries.filter(
    (entry) => entry.component !== MoreEntry && (options.offPage === true || entry.offPage !== true),
  )
}

/** The one component an agent sees with this exact label; throws when none or several have it. */
export async function findAgentEntry(agent: AgentDriver, label: string): Promise<AgentEntry> {
  const entries = await readAgentSnapshot(agent)
  const found = entries.filter((entry) => entry.label === label)
  if (found.length === 1) return found[0]!
  const labels = entries.map((entry) => entry.label).filter(isString)
  throw new AgentExpectationError(
    found.length === 0
      ? `An agent sees no component labelled "${label}". It sees: ${labels.join(", ")}`
      : `${String(found.length)} components are labelled "${label}": ${found.map((entry) => entry.ref).join(", ")}`,
  )
}

/**
 * Throws unless every component an agent sees has a name, and `labels` are all among them: the agent test of the UI
 * SDK skill. Resolves with the entries.
 */
export async function expectAgentCanSee(agent: AgentDriver, labels: readonly string[]): Promise<AgentEntry[]> {
  const entries = await readAgentSnapshot(agent)
  const unnamed = entries.filter((entry) => entry.label === undefined || entry.label === "")
  if (unnamed.length > 0)
    throw new AgentExpectationError(
      `An agent can't name ${unnamed.map((entry) => `${entry.component} ${entry.ref}`).join(", ")}: give each a label`,
    )
  const seen = new Set(entries.map((entry) => entry.label))
  const missing = labels.filter((label) => !seen.has(label))
  if (missing.length > 0)
    throw new AgentExpectationError(`An agent doesn't see ${missing.map((label) => `"${label}"`).join(", ")}`)
  return entries
}

/** The `allow` a person would answer, for `createAgent({ allow: gate.allow })`, and what it was asked. */
export type AgentApprovalGate = {
  /** Allows every step without a `data-agent-confirm` mark, and answers a marked one as the person would now. */
  readonly allow: (step: { confirm?: string | undefined }) => boolean
  /** The person says yes from now on. */
  readonly approve: () => void
  /** The person says no from now on, as at first. */
  readonly decline: () => void
  /** Every `data-agent-confirm` sentence the gate was asked about, in order. */
  readonly asked: readonly string[]
}

/** A person who says no until `approve()`: pass `gate.allow` to the test's `createAgent`. */
export function agentApprovalGate(): AgentApprovalGate {
  let approved = false
  const asked: string[] = []
  return {
    allow: (step) => {
      if (step.confirm === undefined) return true
      asked.push(step.confirm)
      return approved
    },
    approve: () => {
      approved = true
    },
    decline: () => {
      approved = false
    },
    asked,
  }
}

/** How `expectAgentNeedsApproval` checks the person was asked. */
export type AgentApprovalOptions = {
  /** The test bridge's gate: the steps must ask it, fail while it says no, then run once it says yes. */
  readonly gate?: AgentApprovalGate
  /** Words of the `data-agent-confirm` sentence, or a pattern it matches. */
  readonly confirm?: string | RegExp
}

const waitsForPerson = new Set<string>([
  AgentRefusalKind.needsPerson,
  AgentRefusalKind.declined,
  AgentRefusalKind.disallowed,
])

/**
 * Throws unless `steps` wait for a person: they fail without one's yes, and the sentence they're refused with is
 * `confirm`. With a `gate`, they must then run once the person approves, and the gate goes back to saying no. Resolves
 * with the refusal and, with a gate, the approved run's result.
 */
export async function expectAgentNeedsApproval(
  agent: AgentDriver,
  steps: AgentSteps,
  options: AgentApprovalOptions = {},
): Promise<{ refusal: AgentRefusal; approved: AgentActResult | undefined }> {
  const { gate, confirm } = options
  const asked = describeSteps(steps)
  gate?.decline()
  const before = gate?.asked.length ?? 0
  const refused = await runAgentSteps(agent, steps)
  if (refused.ok) throw new AgentExpectationError(`Expected ${asked} to wait for a person, but every step ran`, refused)
  const refusal = agentRefusalOf(refused.error)
  if (!refusal || !waitsForPerson.has(refusal.kind))
    throw new AgentExpectationError(`Expected ${asked} to wait for a person, but ${failureText(refused)}`, refused)
  const sentences = gate ? gate.asked.slice(before) : [refusal.reason]
  if (gate && sentences.length === 0)
    throw new AgentExpectationError(`${asked} failed without asking the gate: ${refusal.message}`, refused)
  if (confirm !== undefined) {
    const says = (text: string) => (isString(confirm) ? text.includes(confirm) : confirm.test(text))
    const marked = (await readAgentSnapshot(agent)).map((entry) => entry.confirm).filter(isString)
    if (!sentences.some(says) && !(refusal.kind === AgentRefusalKind.disallowed && marked.some(says)))
      throw new AgentExpectationError(
        `${asked} waited for a person, but not to confirm ${String(confirm)}: ${[...sentences, ...marked].join("; ")}`,
        refused,
      )
  }
  if (!gate) return { refusal, approved: undefined }
  gate.approve()
  try {
    return { refusal, approved: await expectAgentAllowed(agent, steps) }
  } finally {
    gate.decline()
  }
}
