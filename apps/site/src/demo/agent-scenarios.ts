import type { AgentComponent, AgentStep } from "@ui-sdk/react/agent"

import { isRecord } from "@/lib/narrow"

import { agent, approval, onApprovalAsked } from "../agent"
import { approveOrder, markOrderPaid } from "./orders"
import { roles } from "./permissions"

const AgentTool = { snapshot: "snapshot", query: "query", act: "act" } as const

/** One call the scripted agent makes to the page's tools, as a WebMCP client would send it. */
type ToolCall =
  | { tool: typeof AgentTool.snapshot; input: Record<string, never> }
  | { tool: typeof AgentTool.query; input: { text?: string; within?: string; kind?: string } }
  | { tool: typeof AgentTool.act; input: { steps: AgentStep[] } }

export const StepStatus = {
  running: "running",
  waiting: "waiting",
  done: "done",
  failed: "failed",
} as const
export type StepStatus = (typeof StepStatus)[keyof typeof StepStatus]

type RunnerStep = {
  title: string
  call: ToolCall
  status: StepStatus
  /** What the tool returned, as it returned it; a snapshot lists only the entries the agent goes on to use. */
  response?: unknown
  /** The sentence the person is asked to approve, while the step waits for them. */
  asks?: string
}

type Report = (index: number, step: RunnerStep) => void

export const ScenarioId = {
  approve: "approve",
  refusal: "refusal",
  language: "language",
} as const
export type ScenarioId = (typeof ScenarioId)[keyof typeof ScenarioId]

type Scenario = { id: ScenarioId; label: string; summary: string }

const scenarios: readonly Scenario[] = [
  {
    id: "approve",
    label: "Filter pending and approve SO-1158",
    summary: "Navigates to the orders, filters them to pending and runs orders.approve, which waits for you.",
  },
  {
    id: "refusal",
    label: "Try orders.markPaid as a viewer",
    summary: "Switches to the read-only role and runs orders.markPaid: the step fails with the reason.",
  },
  {
    id: "language",
    label: "Switch to Spanish and read the actions",
    summary: "Switches the shop to Spanish: the labels change, the action names an agent calls stay.",
  },
]

class StoppedError extends Error {}

const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal.aborted) {
      resolve()
      return
    }
    const timer = setTimeout(resolve, ms)
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer)
        resolve()
      },
      { once: true },
    )
  })

function withValuesCounted(response: unknown): unknown {
  if (!isRecord(response) || !isRecord(response.values)) return response
  const count = Object.keys(response.values).length
  return { ...response, values: `${String(count)} fields, left out here` }
}

const failed = (response: unknown) =>
  isRecord(response) && (response.ok === false || typeof response.error === "string")

type Context = { report: Report; signal: AbortSignal; paceMs: number }

function scenarioRun({ report, signal, paceMs }: Context) {
  let index = 0
  async function step<Response>(title: string, request: ToolCall, send: () => Promise<Response> | Response) {
    if (signal.aborted) throw new StoppedError()
    const at = index
    index += 1
    const running: RunnerStep = { title, call: request, status: "running" }
    report(at, running)
    const stopListening = onApprovalAsked((asks) => report(at, { ...running, status: "waiting", asks }))
    let response: Response
    try {
      response = await send()
    } finally {
      stopListening()
    }
    if (signal.aborted) throw new StoppedError()
    const status = failed(response) ? "failed" : "done"
    report(at, { ...running, status, response: withValuesCounted(response) })
    await pause(paceMs, signal)
    return { response, ok: status === StepStatus.done }
  }
  return {
    signal,
    read: async (title: string, pick: (entries: AgentComponent[]) => AgentComponent[]) =>
      (await step(title, { tool: "snapshot", input: {} }, () => pick(agent.snapshot()))).response,
    query: (title: string, input: { text?: string; within?: string; kind?: string }) =>
      step(title, { tool: "query", input }, () => agent.query(input)),
    act: (title: string, steps: AgentStep[]) =>
      step(title, { tool: "act", input: { steps } }, () => agent.act({ steps })),
  }
}

const Seen = {
  nav: "nav",
  select: "select",
  segmentedControl: "segmented-control",
  list: "list",
  serverFilters: "server-filters",
  resourceAction: "resource-action",
} as const

const byKind = (entries: AgentComponent[], component: string, test: (entry: AgentComponent) => boolean = () => true) =>
  entries.find((entry) => entry.component === component && !entry.offPage && test(entry))

const isRoleSelect = (entry: AgentComponent) => roles.some((role) => role === entry.value)
const languages = ["en", "es"]
const isLanguage = (entry: AgentComponent) => languages.some((code) => code === entry.value)

function refOf(entry: AgentComponent | undefined, what: string) {
  if (!entry) throw new Error(`The agent found no ${what} on the page.`)
  return entry.ref
}

const frame = () => new Promise((resolve) => requestAnimationFrame(resolve))

async function settledOn(shows: (entry: AgentComponent) => boolean, signal: AbortSignal, timeoutMs = 8000) {
  const until = performance.now() + timeoutMs
  while (!signal.aborted && performance.now() < until) {
    if (agent.snapshot().some((entry) => !entry.offPage && shows(entry))) return
    // oxlint-disable-next-line no-await-in-loop -- waits a frame between reads until the screen shows it
    await frame()
  }
}

const offers = (entry: AgentComponent, number: string) => (entry.items ?? []).some((item) => item.label === number)

function idOf(response: AgentComponent[] | { error: string }, number: string) {
  if (!Array.isArray(response)) return undefined
  return response.flatMap((entry) => entry.items ?? []).find((item) => item.label === number)?.value
}

type Run = ReturnType<typeof scenarioRun>

const isFilters = (entry: AgentComponent) => entry.component === Seen.serverFilters
const isAction = (id: string) => (entry: AgentComponent) =>
  entry.component === Seen.resourceAction && !entry.offPage && entry.label === id

const usedToNavigate = (entry: AgentComponent) =>
  entry.component === Seen.nav ||
  isFilters(entry) ||
  (entry.component === Seen.select && isRoleSelect(entry)) ||
  (entry.component === Seen.segmentedControl && isLanguage(entry))

async function openOrders(run: Run) {
  const entries = await run.read("Read the page", (all) => all.filter(usedToNavigate))
  const filters = entries.find(isFilters)
  if (filters) return { entries, filters: filters.ref }
  const opened = await run.act("Open the orders", [
    { ref: refOf(byKind(entries, Seen.nav), "navigation"), action: "navigate", args: ["orders"] },
  ])
  if (!opened.ok) throw new Error("The orders didn't open.")
  await settledOn(isFilters, run.signal)
  const orders = await run.read("Read the orders page", (all) => all.filter(usedToNavigate))
  return { entries: orders, filters: refOf(orders.find(isFilters), "orders filters") }
}

async function runOnOrder(run: Run, action: string, number: string, title: string) {
  const found = await run.query(`Find ${number}`, { text: number })
  const id = idOf(found.response, number)
  if (id === undefined) throw new Error(`${number} isn't in the list the agent sees.`)
  if (!agent.snapshot().some(isAction(action))) {
    const list = Array.isArray(found.response)
      ? found.response.find((entry) => entry.component === Seen.list && offers(entry, number))
      : undefined
    const opened = await run.act(`Open ${number}`, [
      { ref: refOf(list, "list of orders"), action: "select", args: [id] },
    ])
    if (!opened.ok) return
    await settledOn(isAction(action), run.signal)
    await run.read(`Read ${number}'s page`, (all) => all.filter(isAction(action)))
  }
  await run.act(title, [{ ref: action, action: "run", args: [{ target: { id: Number(id) } }] }])
}

async function approve(run: Run) {
  const { filters } = await openOrders(run)
  const filtered = await run.act("Filter the orders to pending", [
    { ref: filters, action: "filter", args: ["status", ["pending"]] },
  ])
  if (!filtered.ok) return
  await runOnOrder(run, approveOrder.id, "SO-1158", "Approve SO-1158")
}

async function refusal(run: Run) {
  const { entries } = await openOrders(run)
  const role = refOf(byKind(entries, Seen.select, isRoleSelect), "role select")
  const switched = await run.act("Switch to the viewer role", [{ ref: role, action: "setValue", args: ["viewer"] }])
  if (!switched.ok) return
  await runOnOrder(run, markOrderPaid.id, "SO-1157", "Mark SO-1157 as paid")
}

const named = new Set(["nav", "server-filters", "resource-view", "resource-action", "resource"])

const namesOf = (entries: AgentComponent[]) =>
  entries
    .filter((entry) => named.has(entry.component) && !entry.offPage)
    .map(({ ref, component, label, actions }) => ({ ref, component, label, actions }))

async function language(run: Run) {
  const { entries } = await openOrders(run)
  await run.read("Read the names in English", namesOf)
  const switcher = refOf(byKind(entries, "segmented-control", isLanguage), "language switch")
  const switched = await run.act("Switch the shop to Spanish", [{ ref: switcher, action: "setValue", args: ["es"] }])
  if (!switched.ok) return
  await run.read("Read them again in Spanish", namesOf)
}

const scripts: Record<ScenarioId, (run: Run) => Promise<void>> = { approve, refusal, language }

type RunOptions = { scenario: ScenarioId; report: Report; signal: AbortSignal; paceMs?: number }

/**
 * Runs one scripted agent against the page's own `snapshot`, `query` and `act`, the tools the demo publishes through
 * WebMCP, and reports each call and what it returned. Aborting closes a pending approval and stops before the next call.
 */
async function runScenario({ scenario, report, signal, paceMs = 600 }: RunOptions) {
  signal.addEventListener("abort", () => approval.controller.close(), { once: true })
  try {
    await scripts[scenario](scenarioRun({ report, signal, paceMs }))
  } catch (error) {
    if (error instanceof StoppedError) return
    throw error
  }
}

export { runScenario, scenarios }
export type { RunnerStep, Scenario, ToolCall }
