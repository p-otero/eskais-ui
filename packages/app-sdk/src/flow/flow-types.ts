import type { DraftPersist, RefusalKind } from "../core/constants.ts"
import type { CallContext } from "../core/contracts.ts"
import type { DataLabels } from "../core/data-labels.ts"
import type { Refusal } from "../core/refusal.ts"
import type { Consent } from "../consent/consent.ts"
import type { Draft, FlushOn } from "../draft/draft.ts"
import type { Locale, Text, TextRefusal } from "../i18n/locale.ts"
import type { RouterAdapter } from "../navigation/router.ts"
import type { StandardSchema } from "../resource/schema.ts"
import type { Session } from "../session/session.ts"
import type { PreferencesStore } from "../preferences/stores.ts"

/** Where a flow is: being filled in, checking a step (its guard may call a server), completing, or done. */
export const FlowStatus = {
  editing: "editing",
  checking: "checking",
  completing: "completing",
  completed: "completed",
} as const
export type FlowStatus = (typeof FlowStatus)[keyof typeof FlowStatus]

/** A step against the current one, for a progress indicator. */
export const FlowStepState = { complete: "complete", current: "current", upcoming: "upcoming" } as const
export type FlowStepState = (typeof FlowStepState)[keyof typeof FlowStepState]

/** A guard's answer: `true` or nothing goes on, `false` refuses with the catalog's `flow.refused`, a refusal with its reason. */
export type FlowGuardAnswer = boolean | Refusal | TextRefusal | undefined

export type FlowGuardContext = {
  signal: AbortSignal
  session: Session | undefined
  locale: Locale | undefined
}

export type FlowStepOptions<V> = {
  id: string
  /** By default `flows.<flow>.steps.<step>` in the locale, or the id. */
  label?: Text
  /** By default `flows.<flow>.descriptions.<step>` in the locale, when it has one. */
  description?: Text
  /** The step's fields, checked against the flow's `schema`, and only they. */
  fields?: readonly (keyof V & string)[]
  /** The step's own schema, instead of `fields`. */
  schema?: StandardSchema
  /** Legal acceptances the step asks for, each in its own field. */
  consents?: readonly Consent[]
  /** Runs once the step is valid, before moving on; it may call a server and refuse with a reason. */
  guard?: (values: Partial<V>, context: FlowGuardContext) => FlowGuardAnswer | Promise<FlowGuardAnswer>
  /** Leaves the step out while it's true: a business account's step for a person. */
  skip?: (values: Partial<V>) => boolean
}

export type FlowOptions<V> = {
  id: string
  /** The whole flow's schema: `fields` steps check their part of it, and completing parses all of it. */
  schema: StandardSchema<unknown, V>
  steps: readonly FlowStepOptions<V>[]
  initial?: Partial<V>
  /** Where progress is kept so a reload resumes: `DraftPersist.memory` by default, `local`, or a store of yours. */
  persist?: DraftPersist | PreferencesStore
  /** How long stored progress resumes, in ms. Default a week. */
  ttl?: number
  /** Fields never stored with the progress, such as a password. */
  forget?: readonly (keyof V & string)[]
  /** Asks before leaving a flow that has begun: on closing the tab and on in-app navigation. Default true. */
  guard?: boolean
  /** Saves progress at once on these too (a route change, the session ending…). */
  flushOn?: readonly FlushOn[]
  onComplete: (values: V, context: CallContext) => Promise<unknown>
}

export type FieldIssue = { path: string; message: string }

/** A move that didn't happen: `unavailable` (invalid, first step…) or `refused` (a guard said no), with why. */
export type FlowRefusal = Refusal & { kind: RefusalKind; issues: readonly FieldIssue[] }

export type FlowMove = true | FlowRefusal

export type FlowStepView = {
  id: string
  label: string
  description: string | undefined
  state: FlowStepState
}

export type FlowSnapshot<V> = {
  values: Partial<V>
  /** The current step's id. */
  step: string
  /** Its position among the steps that apply, from 0. */
  index: number
  /** The steps that apply now, skipped ones left out. */
  steps: readonly FlowStepView[]
  first: boolean
  last: boolean
  status: FlowStatus
  /** The current step's invalid fields, after a refused `next`. */
  issues: readonly FieldIssue[]
  /** Why the current step's guard refused. */
  refusal: string | undefined
  /** When the progress a reload resumed was saved. */
  resumed: Date | undefined
}

export type FlowProgress<V> = { values: Partial<V>; step: string }

export type FlowStartOptions = {
  locale?: Locale | undefined
  /** The refusals' and progress' words: the locale's by default. */
  labels?: DataLabels | undefined
  session?: Session | undefined
  /** Keeps one person's progress apart from another's: their user id. */
  key?: string | undefined
}

export type FlowRun<V> = {
  readonly flow: Flow<V>
  readonly draft: Draft<FlowProgress<V>>
  getSnapshot(): FlowSnapshot<V>
  subscribe(listener: () => void): () => void
  /** Merges values in; each change is kept with the progress. */
  change(values: Partial<V>): void
  /** `change` for a form's values by field name, which a form library types loosely. */
  changeFields(values: Readonly<Record<string, unknown>>): void
  /** Checks the current step's fields, consents and guard, then moves to the next step that applies. */
  next(): Promise<FlowMove>
  /** Moves to the previous step that applies, keeping every value; stops a guard that's running. */
  back(): FlowMove
  /** A step before the current one at once; one after it through `next`, step by step. */
  goTo(step: string): Promise<FlowMove>
  /** Goes to the last step, checks every step, parses the values and runs `onComplete`. Its error is thrown. */
  complete(): Promise<FlowMove>
  /** Loads the progress a previous visit kept; true when there was some. */
  resume(): Promise<boolean>
  restart(): void
  guard(router: RouterAdapter | undefined, ask?: () => Promise<boolean>): () => void
}

export type Flow<V> = {
  readonly id: string
  readonly options: FlowOptions<V>
  start(options?: FlowStartOptions): FlowRun<V>
  /**
   * A step's form schema: its fields (from the flow's schema, or its own) and its consents, whose issue carries the
   * `consent.required` code. Other fields pass as they are.
   */
  stepSchema(step: string): StandardSchema<Record<string, unknown>, Record<string, unknown>>
}
