import { isBoolean, isRecord, isString } from "../core/guards.ts"

export type AgentStep = { ref: string; action: string; args?: unknown[] }

/** What `act` resolves with: UI SDK's result. */
export type AgentActResult = {
  ok: boolean
  error?: { step?: number | undefined; message: string } | undefined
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

/** The bridge from `createAgent()` (`@ui-sdk/react/agent`), or `pageAgent(page)` in a browser. */
export type AgentDriver = {
  act: (input: { steps: AgentStep[] }) => Promise<AgentActResult>
  snapshot: () => readonly AgentEntry[] | Promise<readonly AgentEntry[]>
}

/** What a page function receives: the bridge tool to call, its input, and the global that holds the bridge, if any. */
export type AgentPageCall = { tool: string; input: Record<string, unknown>; global: string | null }

/** The part of a Playwright `Page` the helpers use. */
export type AgentPage = {
  evaluate(pageFunction: (call: AgentPageCall) => Promise<unknown>, call: AgentPageCall): Promise<unknown>
  addInitScript(script: () => void): Promise<unknown>
}

/** Where `pageAgent` finds the app's bridge. */
export type PageAgentOptions = {
  /**
   * The name of a global that holds the bridge (`window.agent = createAgent()` in a test build). Without it, the page's
   * WebMCP tools: the app calls `registerTools(agent, { allow })`, and the browser has `document.modelContext` or the
   * test called `provideModelContext(page)` first.
   */
  readonly global?: string
}

type ModelTool = { name: string }
type ModelContext = {
  getTools: () => Promise<ModelTool[]>
  executeTool: (tool: ModelTool, input: unknown) => Promise<unknown>
}

// Spec: runs in the page, so it is serialized and can't reach anything outside itself, the guards included. A WebMCP
// tool may answer JSON text, which `fromPage` parses.
async function callInPage(call: AgentPageCall): Promise<unknown> {
  if (call.global !== null) {
    const bridge: unknown = Reflect.get(globalThis, call.global)
    const method: unknown = Reflect.get(Object(bridge), call.tool)
    // oxlint-disable-next-line unicorn/no-instanceof-builtins -- runs in the page, which made the value: one realm, and the guards can't come along
    if (!(method instanceof Function)) throw new Error(`window.${call.global} has no ${call.tool}(): is it the agent?`)
    const output: unknown = await Reflect.apply(method, bridge, call.tool === "snapshot" ? [] : [call.input])
    return JSON.parse(JSON.stringify(output))
  }
  // oxlint-disable-next-line unicorn/consistent-function-scoping -- the page gets this function alone, serialized
  const isModelContext = (value: unknown): value is ModelContext =>
    value !== null && value !== undefined && "getTools" in Object(value) && "executeTool" in Object(value)
  const context: unknown = Reflect.get(document, "modelContext")
  if (!isModelContext(context))
    throw new Error("The page has no document.modelContext: call provideModelContext(page) before page.goto")
  const tool = (await context.getTools()).find((each) => each.name === call.tool)
  if (tool === undefined)
    throw new Error(`The page has no WebMCP tool "${call.tool}": does the app call registerTools(agent, { allow })?`)
  return context.executeTool(tool, call.input)
}

// Spec: a stand-in for WebMCP's `document.modelContext`, for a browser without it; runs in the page before its scripts.
function standInModelContext() {
  if (Reflect.get(document, "modelContext") !== undefined) return
  type Tool = { name: string; execute: (input: unknown, client: object) => unknown }
  const tools = new Map<string, Tool>()
  Object.defineProperty(document, "modelContext", {
    value: {
      registerTool(tool: Tool, { signal }: { signal?: AbortSignal } = {}) {
        tools.set(tool.name, tool)
        signal?.addEventListener("abort", () => tools.delete(tool.name))
        return Promise.resolve()
      },
      getTools: () => Promise.resolve([...tools.values()]),
      executeTool: async (tool: Tool, input: unknown) => JSON.stringify(await tools.get(tool.name)?.execute(input, {})),
    },
  })
}

/**
 * Gives a page whose browser lacks WebMCP a `document.modelContext`, so the app's `registerTools` registers the agent's
 * tools there. Call it before `page.goto`.
 */
export async function provideModelContext(page: AgentPage): Promise<void> {
  await page.addInitScript(standInModelContext)
}

const isEntry = (value: unknown): value is AgentEntry =>
  isRecord(value) && isString(value.ref) && isString(value.component) && Array.isArray(value.actions)

const isActResult = (value: unknown): value is AgentActResult => isRecord(value) && isBoolean(value.ok)

const fromPage = (output: unknown): unknown => (isString(output) ? JSON.parse(output) : output)

/**
 * The app's agent in a Playwright page: `decisionOf((await pageAgent(page).act({ steps })).error)`. Each call runs
 * in the page through its WebMCP tools, where the app's `registerTools` `allow` applies, or the global in `options`.
 */
export function pageAgent(page: AgentPage, options: PageAgentOptions = {}): AgentDriver {
  const global = options.global ?? null
  return {
    act: async ({ steps }: { steps: AgentStep[] }) => {
      const result = fromPage(await page.evaluate(callInPage, { tool: "act", input: { steps }, global }))
      if (!isActResult(result)) throw new TypeError(`act returned ${JSON.stringify(result)}, not a result`)
      return result
    },
    snapshot: async () => {
      const entries = fromPage(await page.evaluate(callInPage, { tool: "snapshot", input: {}, global }))
      if (!Array.isArray(entries)) throw new TypeError(`snapshot returned ${JSON.stringify(entries)}, not a list`)
      return entries.filter(isEntry)
    },
  }
}
