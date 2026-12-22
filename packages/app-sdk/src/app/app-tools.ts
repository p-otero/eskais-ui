import { actorAttempt, actorOperations } from "../action/action-call.ts"
import { AgentPolicy, TargetKind, DecisionKind, Oversight, RefusalKind } from "../core/constants.ts"
import { approvalDecision, decisionOf, deniedDecision, type Decision } from "../core/decision.ts"
import { isFunction, isNumber, isRecord, isString } from "../core/guards.ts"
import type { AppActor, On } from "./app-actor-types.ts"
import { isVerb, operationId, type DescribeOptions, type Operation } from "./app-describe.ts"

/** One step an agent asks for: an operation's id (`orders.refund`, `orders.update`), its rows or ids, its input. */
export type AppStep = {
  readonly id: string
  readonly on?: unknown
  readonly input?: unknown
}

/**
 * Decides each step the agent asks for, in the shape UI SDK's `registerTools` gives its own, so one `allow` serves both:
 * `confirm` is set when a person must agree, and `true` answers for them.
 */
export type AppToolsAllow = (
  step: {
    readonly ref: string
    readonly component: string
    readonly label?: string
    readonly action: string
    readonly args: readonly unknown[]
    readonly confirm?: string
  },
  context: { readonly signal: AbortSignal },
) => boolean | Promise<boolean>

export type AppToolsOptions = { allow?: AppToolsAllow | undefined }

/** A WebMCP tool: what `document.modelContext.registerTool` takes. */
export type AppTool = {
  readonly name: string
  readonly description: string
  readonly inputSchema: Readonly<Record<string, unknown>>
  readonly annotations: { readonly readOnlyHint: boolean }
  execute(input: unknown): Promise<unknown>
}

export type AppTools = {
  readonly tools: readonly AppTool[]
  /** Registers them where the browser has `document.modelContext`; the function it returns takes them away. */
  register(): () => void
}

/** What `app_run` answers: the result, or the decision that stopped the step. */
export type AppStepResult =
  | { readonly ok: true; readonly result: unknown }
  | { readonly ok: false; readonly decision: Decision }

const idSchema = { anyOf: [{ type: "string" }, { type: "number" }] } as const
const idsSchema = { anyOf: [...idSchema.anyOf, { type: "array", items: idSchema }] } as const

const isId = (value: unknown) => isString(value) || isNumber(value)

// Security: only ids; a row an agent writes out is never trusted, the app reads the stored one.
const isIds = (on: unknown) => on === undefined || isId(on) || (Array.isArray(on) && on.every(isId))

const stepSchema = {
  type: "object",
  properties: {
    id: { type: "string", description: "An operation's id from app_describe: `orders.refund`, `orders.update`." },
    on: { ...idsSchema, description: "The row's id, or ids for a bulk step; leave it out for a global one." },
    input: { description: "The operation's input, when it takes one." },
  },
  required: ["id"],
} as const

const describeSchema = {
  type: "object",
  properties: {
    resource: { type: "string", description: "A resource's key: its operations only." },
    on: { ...idsSchema, description: "A row's id or ids: each operation comes with this agent's decision for them." },
    text: { type: "string", description: "Only operations whose id or label contains it." },
  },
} as const

function stepOf(input: unknown): AppStep {
  if (!isRecord(input) || !isString(input.id)) throw new TypeError("An app step needs the operation's `id`.")
  return { id: input.id, on: input.on, input: input.input }
}

function describeOf(input: unknown): DescribeOptions {
  if (!isRecord(input)) return {}
  return {
    ...(isString(input.resource) ? { resource: input.resource } : {}),
    ...(input.on === undefined || !isIds(input.on) ? {} : { on: input.on }),
    ...(isString(input.text) ? { text: input.text } : {}),
  }
}

function notIds(): Decision {
  return deniedDecision("`on` takes a row's id or ids, as app_describe lists them, never a row.", {
    code: RefusalKind.unavailable,
  })
}

function unknownOperation(id: string): Decision {
  return deniedDecision(`There's no operation "${id}": app_describe lists them.`, { code: RefusalKind.unavailable })
}

/**
 * The app's logic as two WebMCP tools beside UI SDK's: `app_describe` (what exists and, with `on`, what this agent may
 * do to those rows) and `app_run` (an `AppStep`: the result or the decision that stopped it). UI tools act on what's
 * on screen, these on the app's actions; one `allow` decides both. A step that needs a person's
 * confirmation asks `allow`, and without one answers `needs-approval`; an action kept from agents isn't there.
 */
export function appTools(me: AppActor, options: AppToolsOptions = {}): AppTools {
  const { operations, read } = me[actorOperations]
  const find = (id: string): Operation | undefined => operations.find((operation) => operationId(operation) === id)

  async function confirmed(operation: Operation, step: AppStep, rows: On): Promise<Decision | undefined> {
    if (isVerb(operation)) return undefined
    const action = operation
    if (action.agent !== AgentPolicy.ask) return undefined
    const target =
      rows === undefined || rows === null
        ? { kind: TargetKind.none }
        : Array.isArray(rows)
          ? { kind: TargetKind.rows, rows }
          : { kind: TargetKind.row, row: rows }
    const words = action.confirmFor(target)
    const reason = words?.description ?? words?.title ?? action.label
    if (options.allow === undefined) return approvalDecision([{ kind: Oversight.confirm, reason }])
    const asked = await options.allow(
      { ref: step.id, component: "app", label: action.label, action: "run", args: [step], confirm: reason },
      { signal: new AbortController().signal },
    )
    return asked ? undefined : deniedDecision(reason, { rule: "allow" })
  }

  async function run(input: unknown): Promise<AppStepResult> {
    const step = stepOf(input)
    const operation = find(step.id)
    if (operation === undefined) return { ok: false, decision: unknownOperation(step.id) }
    if (!isIds(step.on)) return { ok: false, decision: notIds() }
    try {
      const rows = await read(operation, step.on, new AbortController().signal)
      const decision = me.check(operation, { on: rows })
      if (decision.kind === DecisionKind.denied) return { ok: false, decision }
      const stopped = await confirmed(operation, step, rows)
      if (stopped !== undefined) return { ok: false, decision: stopped }
      return { ok: true, result: await me[actorAttempt](operation, { on: rows, input: step.input }) }
    } catch (failure) {
      const decision = decisionOf(failure)
      if (decision === undefined) throw failure
      return { ok: false, decision }
    }
  }

  const tools: readonly AppTool[] = [
    {
      name: "app_describe",
      description:
        "Lists the app's operations (resources' verbs and actions) with whether each asks its person first (`agent` is `ask`); with `on`, whether this agent may run each on those rows, and why not. The first 100: `text` finds the rest. For what's on the screen, use the page's own tools.",
      inputSchema: describeSchema,
      annotations: { readOnlyHint: true },
      execute: (input) => me.describe(describeOf(input)),
    },
    {
      name: "app_run",
      description:
        "Runs one operation from app_describe on rows by id, under the same checks a person meets: answers its result, or the decision that stopped it (denied with the reason, or needs-approval when its person must confirm).",
      inputSchema: stepSchema,
      annotations: { readOnlyHint: false },
      execute: run,
    },
  ]

  return {
    tools,
    register() {
      const context: unknown =
        Reflect.get(globalThis, "document") === undefined ? undefined : Reflect.get(document, "modelContext")
      const registerTool: unknown = isRecord(context) ? context.registerTool : undefined
      if (!isFunction(registerTool)) return () => {}
      const registration = new AbortController()
      for (const tool of tools)
        void Promise.resolve(Reflect.apply(registerTool, context, [tool, { signal: registration.signal }]))
      return () => {
        registration.abort()
      }
    },
  }
}
