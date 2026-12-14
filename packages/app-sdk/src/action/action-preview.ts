import type { RevisionChange, RevisionKind } from "../history/history.ts"

/** One record an action would change, and how: what a preview lists and an approval shows. */
export type PreviewRecord = {
  readonly id: string
  /** As the record reads: "Order 1042". */
  readonly title?: string | undefined
  /** The resource's key, when it isn't the action's. */
  readonly resource?: string | undefined
  /** `updated` by default. */
  readonly kind?: RevisionKind | undefined
  /** The record as it is, where an amount's currency is read from it. */
  readonly record?: unknown
  /** The fields it would change, before and after. */
  readonly changes?: readonly RevisionChange[] | undefined
}

/** What an action would do, worked out without doing it. */
export type ActionPreview = {
  /** One sentence for people: "Refunds 3 orders, 240 € in all." */
  readonly summary?: string | undefined
  readonly records?: readonly PreviewRecord[] | undefined
}
