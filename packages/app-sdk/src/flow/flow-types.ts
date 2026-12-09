import type { DraftPersist, RefusalKind } from "../core/constants.ts"
import type { AttachContext, CallContext } from "../core/contracts.ts"
import type { DataLabels } from "../core/data-labels.ts"
import type { Refusal } from "../core/refusal.ts"
import type { Consent } from "../consent/consent.ts"
import type { Draft, FlushOn } from "../draft/draft.ts"
import type { Locale, Text, TextRefusal } from "../i18n/locale.ts"
import type { RouterAdapter } from "../navigation/router.ts"
import type { StandardSchema } from "../resource/schema.ts"
import type { Session } from "../session/session.ts"
import type { PreferencesStore } from "../preferences/stores.ts"

export const FlowStatus = {
  editing: "editing",
  checking: "checking",
  completing: "completing",
  completed: "completed",
} as const
export type FlowStatus = (typeof FlowStatus)[keyof typeof FlowStatus]

export const FlowStepState = { complete: "complete", current: "current", upcoming: "upcoming" } as const
export type FlowStepState = (typeof FlowStepState)[keyof typeof FlowStepState]

/** `true` or nothing goes on; `false` refuses with the catalog's `flow.refused`; a refusal refuses with its reason. */
export type FlowGuardAnswer = boolean | Refusal | TextRefusal | undefined

export type FlowGuardContext = {
  signal: AbortSignal
  session: Session | undefined
  locale: Locale | undefined
}

export type FlowStepOptions<V> = {
  id: string
  /** Default `flows.<flow>.steps.<step>` in the locale, or the id. */
  label?: Text
  /** Default `flows.<flow>.descriptions.<step>` in the locale, when it has one. */
  description?: Text
  /** Checked against the flow's `schema`, and only they. */
  fields?: readonly (keyof V & string)[]
  /** Instead of `fields`. */
  schema?: StandardSchema
  consents?: readonly Consent[]
  /** Runs once the step is valid, before moving on. */
  guard?: (values: Partial<V>, context: FlowGuardContext) => FlowGuardAnswer | Promise<FlowGuardAnswer>
  /** Leaves the step out while it's true. */
  skip?: (values: Partial<V>) => boolean
}

/** The flow's effect once every step passed: it gets the parsed values. */
export type FlowEffect<V> = (values: V, context: CallContext) => Promise<unknown>

export type FlowOptions<V> = FlowOptionsBase<V> &
  (
    | { run: FlowEffect<V>; onComplete?: undefined }
    | {
        /** @deprecated Use `run`. */
        onComplete: FlowEffect<V>
        run?: undefined
      }
  )

type FlowOptionsBase<V> = {
  id: string
  /** `fields` steps check their part of it; completing parses all of it. */
  schema: StandardSchema<unknown, V>
  steps: readonly FlowStepOptions<V>[]
  initial?: Partial<V>
  /** Where progress is kept so a reload resumes. Default `DraftPersist.memory`. */
  persist?: DraftPersist | PreferencesStore
  /** In ms. Default a week. */
  ttl?: number
  /** Fields never stored with the progress. */
  forget?: readonly (keyof V & string)[]
  /** Asks before leaving a begun flow, on closing the tab and on in-app navigation. Default true. */
  guard?: boolean
  flushOn?: readonly FlushOn[]
}

export type FieldIssue = { path: string; message: string }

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
  step: string
  /** Among the steps that apply, from 0. */
  index: number
  /** Skipped steps left out. */
  steps: readonly FlowStepView[]
  first: boolean
  last: boolean
  status: FlowStatus
  /** After a refused `next`. */
  issues: readonly FieldIssue[]
  refusal: string | undefined
  resumed: Date | undefined
}

export type FlowProgress<V> = { values: Partial<V>; step: string }

export type FlowOpenOptions = {
  /** Default the app's language. */
  locale?: Locale | undefined
  /** Default the locale's. */
  labels?: DataLabels | undefined
  session?: Session | undefined
  /** Keeps one person's stored progress apart from another's. */
  key?: string | undefined
}

/** @deprecated Use `FlowOpenOptions`. */
export type FlowStartOptions = FlowOpenOptions

export type FlowRun<V> = {
  readonly flow: Flow<V>
  readonly draft: Draft<FlowProgress<V>>
  getSnapshot(): FlowSnapshot<V>
  subscribe(listener: () => void): () => void
  /** Each change is kept with the progress. */
  change(values: Partial<V>): void
  changeFields(values: Readonly<Record<string, unknown>>): void
  /** Checks the current step's fields, consents and guard first. */
  next(): Promise<FlowMove>
  /** Keeps every value, and stops a guard that's running. */
  back(): FlowMove
  /** A step before the current one at once; one after it through `next`, step by step. */
  goTo(step: string): Promise<FlowMove>
  /** Checks every step, parses the values and runs `run`, whose error it throws. */
  complete(): Promise<FlowMove>
  /** True when a previous visit kept progress. */
  resume(): Promise<boolean>
  restart(): void
  /**
   * Asks before leaving a begun flow (the tab, and in-app navigation through `router` with an `ask`) and saves at once
   * on the flow's `flushOn` events. Returns the detach.
   */
  attach(context?: AttachContext): () => void
  /** Stops a guard that's running and detaches what `attach` hooked into the page. The stored progress stays. */
  close(): void
  /** @deprecated Use `attach({ router, ask })`. */
  guard(router: RouterAdapter | undefined, ask?: () => Promise<boolean>): () => void
}

export type Flow<V> = {
  readonly id: string
  readonly options: FlowOptions<V>
  /** A run of the flow, with its own values and stored progress, until `close`. */
  open(options?: FlowOpenOptions): FlowRun<V>
  /** @deprecated Use `open`. */
  start(options?: FlowOpenOptions): FlowRun<V>
  /** A consent's issue carries the `consent.required` code. Other fields pass as they are. */
  stepSchema(step: string): StandardSchema<Record<string, unknown>, Record<string, unknown>>
}
