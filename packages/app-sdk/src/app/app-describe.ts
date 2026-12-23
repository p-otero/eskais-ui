import type { AnyAction } from "../action/action.ts"
import { ResourceAction, type AgentPolicy } from "../core/constants.ts"
import type { Decision } from "../core/decision.ts"
import { isString } from "../core/guards.ts"
import type { AnyResource } from "../resource/resource-types.ts"

/** What `me.describe()` lists: one resource's, the ones a `text` matches, and with `on` each one's decision. */
export type DescribeOptions = {
  /** A resource's key: its verbs and actions only. */
  resource?: string | undefined
  /** The row, its id, rows or ids: each operation comes with its decision for them. */
  on?: unknown
  /** Only operations whose id or label contains it, case ignored. */
  text?: string | undefined
  /** How many it lists: 100 by default; `text` finds the rest. */
  limit?: number | undefined
}

/** A resource's verb (`orders.update`) or an action (`orders.refund`), as an agent reads it. */
export type DescribedOperation = {
  readonly id: string
  readonly label: string
  readonly resource?: string | undefined
  /** An action's `agent`: `ask` when the agent's person must say yes first. */
  readonly agent?: AgentPolicy | undefined
  /** Whether it takes an input. */
  readonly input: boolean
  /** With `on`: whether this actor may run it on those rows. */
  readonly decision?: Decision | undefined
}

export type AppDescription = {
  readonly operations: readonly DescribedOperation[]
  /** How many matched, before `limit`. */
  readonly total: number
}

/** A resource's verbs, then an action, as `describe` and an agent's step name them. */
export type Operation = AnyAction | readonly [ResourceAction, AnyResource]

const verbs = [ResourceAction.list, ResourceAction.create, ResourceAction.update, ResourceAction.remove] as const

export const describedLimit = 100

export function operationsOf(resources: readonly AnyResource[], actions: readonly AnyAction[]): readonly Operation[] {
  return [...resources.flatMap((resource) => verbs.map((verb): Operation => [verb, resource])), ...actions]
}

export const isVerb = (operation: Operation): operation is readonly [ResourceAction, AnyResource] =>
  Array.isArray(operation)

export function operationId(operation: Operation): string {
  return isVerb(operation) ? `${operation[1].key}.${operation[0]}` : operation.id
}

export function resourceOf(operation: Operation): AnyResource | undefined {
  return isVerb(operation) ? operation[1] : operation.options.resource
}

export function describeOperation(operation: Operation): DescribedOperation {
  if (isVerb(operation)) {
    const [verb, resource] = operation
    return {
      id: operationId(operation),
      label: `${resource.label(2)}: ${verb}`,
      resource: resource.key,
      input: verb === ResourceAction.create || verb === ResourceAction.update,
    }
  }
  const resource = operation.options.resource?.key
  return {
    id: operation.id,
    label: operation.label,
    ...(resource === undefined ? {} : { resource }),
    ...(operation.agent === undefined ? {} : { agent: operation.agent }),
    input: operation.options.input !== undefined,
  }
}

export function matching(operations: readonly Operation[], { resource, text }: DescribeOptions): readonly Operation[] {
  const wanted = isString(text) ? text.toLowerCase() : undefined
  return operations.filter((operation) => {
    if (resource !== undefined && resourceOf(operation)?.key !== resource) return false
    if (wanted === undefined) return true
    const described = describeOperation(operation)
    return described.id.toLowerCase().includes(wanted) || described.label.toLowerCase().includes(wanted)
  })
}
