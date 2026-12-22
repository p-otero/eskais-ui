import { warnInDevelopment } from "../core/development.ts"
import { canContextOf, type CanAnswer, type CanContext, type Has } from "../permissions/permissions.ts"

/** What `can` couldn't answer: it threw. */
export const CanUnknown = { failed: "failed" } as const
export type CanUnknown = (typeof CanUnknown)[keyof typeof CanUnknown]

/** Who `can` is asked for: a session, or what stands in for one. */
export type CanSource = { readonly has: Has; readonly user: unknown } | undefined

/**
 * `can`'s answer on `row`, `undefined` where there's none (a global action, ⌘K, an agent's list, a select-all), never a
 * throw: one that throws is `failed`, said to the developer in development.
 */
export function askCan<T>(
  can: ((context: CanContext & { readonly row?: T | undefined }) => CanAnswer) | undefined,
  session: CanSource,
  row: T | undefined,
  id: string,
): CanAnswer | CanUnknown | undefined {
  try {
    const context = canContextOf(session)
    return can?.(row === undefined ? context : { ...context, row })
  } catch (failure) {
    warnInDevelopment(`"${id}": its \`can\` threw, so it isn't known whether it may run: ${String(failure)}`)
    return CanUnknown.failed
  }
}
