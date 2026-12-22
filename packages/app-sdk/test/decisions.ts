import { expect } from "vitest"

import { DecisionKind, RefusalKind } from "../src/core/constants.ts"

/** Matches any `allowed` decision. */
export const allowed: unknown = expect.objectContaining({ kind: DecisionKind.allowed })

/** Matches a `denied` decision with this reason, and the other fields given. */
export function denied(reason?: unknown, more: Record<string, unknown> = {}): unknown {
  return expect.objectContaining({ kind: DecisionKind.denied, ...(reason === undefined ? {} : { reason }), ...more })
}

/** Matches an `unavailable` denial with this reason. */
export const unavailable = (reason?: unknown): unknown => denied(reason, { code: RefusalKind.unavailable })

/** A raw refusal, as a `can` or a session answers. */
export const denial = (reason: string) => ({ allowed: false as const, reason })
