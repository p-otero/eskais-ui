import { userScope } from "./scope.ts"

type Caller = {
  readonly user?: unknown
  readonly tenant?: string | undefined
  readonly actors?: readonly { readonly id: string }[] | undefined
}

/**
 * Whose call a run is, for an action's concurrency: the tenant, the person and the agent acting for them. Two runs of
 * one action for different people never join, block or abort each other.
 */
export function callerKey(session: Caller | undefined): string {
  const person = userScope(session)
  const actors = session?.actors?.map((actor) => actor.id) ?? (person === null ? [] : [person])
  return JSON.stringify([session?.tenant ?? null, person, actors])
}
