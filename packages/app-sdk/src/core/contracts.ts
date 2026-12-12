import type { RestWire } from "../services/rest-wire.ts"
import type {
  Operation,
  CursorDirection,
  ExportFormat,
  PagePositionKind,
  SortDirection,
  TargetKind,
  TotalKind,
} from "./constants.ts"
import type { RouterAdapter } from "../navigation/router.ts"
import type { Errors } from "../errors/define-errors.ts"
import type { Session } from "../session/session.ts"
import type { TenantTransport } from "../tenant/tenant.ts"
import type { AggregateQuery, AggregateResult } from "../metric/aggregate.ts"
import { isFunction, isRecord } from "./guards.ts"

export type CallContext = {
  signal: AbortSignal
  session?: Session | undefined
  /** The same on every retry of one submit, for an `Idempotency.key` write: send it as `Idempotency-Key`. */
  idempotencyKey?: string | undefined
}

/** What a synchronous check asks with: the last argument of every `check*` method. */
export type CheckContext = {
  /** The signed-in person's; nothing asks a session without one. */
  session?: Session | undefined
  /** The reason a rule's bare `false` refuses with: the catalog's `notAllowed`. Empty by default. */
  notAllowed?: string | undefined
}

/** What a run goes with: the last argument of `execute`, `start` and the other acts that call a service. */
export type RunOptions = {
  session?: Session | undefined
  signal?: AbortSignal | undefined
  /** The `DataLayer` passes its own. */
  errors?: Errors | undefined
  /** A new one per run by default. */
  idempotencyKey?: string | undefined
}

/** A `Session` always has `can`; a `CheckContext` never does. */
export function isSession(value: unknown): value is Session {
  return isRecord(value) && isFunction(value.can)
}

/** Reads a check's last arguments in the bag form or the deprecated positional `(session?, notAllowed?)`. */
export function checkContext(given: CheckContext | Session | undefined, notAllowed?: string): CheckContext {
  if (given === undefined || isSession(given))
    return { session: given, ...(notAllowed === undefined ? {} : { notAllowed }) }
  return given
}

/** Runs `call` with the run's signal (its own when none is given) and session, through `errors` when given. */
export function callWith<R>(
  run: RunOptions,
  operation: Operation,
  call: (context: CallContext) => Promise<R>,
): Promise<R> {
  const signal = run.signal ?? new AbortController().signal
  const { session, idempotencyKey } = run
  if (run.errors) return run.errors.run(call, { operation, signal, session, idempotencyKey })
  return call({ signal, session, ...(idempotencyKey === undefined ? {} : { idempotencyKey }) })
}

/** A count of the rows the list shows for the same filter and `search`. */
export type CountContext = CallContext & { search?: string | undefined }

export type SortSpec = { field: string; direction: SortDirection }

export type PagePosition = { page: number } | { cursor: string | null; direction: CursorDirection }

export type Query<F = Record<string, unknown>> = {
  filter: F
  search?: string | undefined
  sort: readonly SortSpec[]
  size: number
  position: PagePosition
  /** Relations to embed in the page if the server can; a service may ignore it, and the rest is read in batches. */
  include?: readonly string[] | undefined
}

export type Page<T> = {
  items: T[]
  total?: number
  totalEstimate?: number
  hasMore?: boolean
  hasPrevious?: boolean
  nextCursor?: string | null
  prevCursor?: string | null
}

export type SourceCapabilities = {
  position: PagePositionKind
  total?: TotalKind
  maxPageSize?: number
  /** The most ids one `getMany` takes; unlimited by default. */
  batchSize?: number
  /** Sorts by a related record's field (`customer.name`); off by default. */
  relationSort?: boolean
}

export type Version = string | number

export type Target<Id, F> =
  | { kind: typeof TargetKind.ids; ids: readonly Id[] }
  | { kind: typeof TargetKind.query; filter: F; search?: string | undefined; except: readonly Id[] }

export type ResourceCapabilities = SourceCapabilities & {
  /** `create`, `update`, `remove`, `restore` and `import` are refused. */
  readOnly?: boolean
  restore?: boolean
  versioned?: boolean
  /** `update` replaces the whole record (a `PUT`), so a form sends every field it shows, not only the changed ones. */
  replaces?: boolean
  bulkByQuery?: boolean
  /** How each request carries the session's tenant (`restService`'s `tenant`); `undefined` when it carries none. */
  tenant?: TenantTransport
}

/** The file, a link to it (storage's, which the browser opens itself), or the id of the job making it. */
export type ExportResult = { file: Blob } | { download: string } | { job: string }

export interface ResourceService<
  T,
  Id = string,
  F = Record<string, unknown>,
  Create = Partial<T>,
  Update = Partial<T>,
> {
  capabilities: ResourceCapabilities
  list(query: Query<F>, context: CallContext): Promise<Page<T>>
  count?(filter: F, context: CountContext): Promise<number>
  get(id: Id, context: CallContext): Promise<T>
  getMany?(ids: readonly Id[], context: CallContext): Promise<T[]>
  create(input: Create, context: CallContext): Promise<T>
  update(id: Id, patch: Update, context: CallContext & { version?: Version | undefined }): Promise<T>
  /** `version` is given only when one record of a versioned resource is removed. */
  remove(target: Target<Id, F>, context: CallContext & { version?: Version | undefined }): Promise<void>
  restore?(target: Target<Id, F>, context: CallContext): Promise<void>
  /**
   * Exports on the server. `restService` reads the file from the contract's `?export=` query, with `columns` in their
   * order and the headers of any other call, so an error rejects instead of reading as the file.
   */
  export?(
    query: Omit<Query<F>, "position" | "size">,
    format: ExportFormat,
    context: CallContext & { columns?: readonly string[] | undefined },
  ): Promise<ExportResult>
  /**
   * A metric's value computed where the rows are (`restService({ aggregate: true })` asks the backend's `?aggregate=`);
   * without it `defineMetric` reads the rows and computes it in the browser.
   */
  aggregate?(query: AggregateQuery<F>, context: CallContext): Promise<AggregateResult>
  /** The version of the copy it's given, as it was read, never the server's current one: a form sends it back. */
  versionOf?(row: T): Version | undefined
  /** Set by `restService`: how it calls the backend, for `app-sdk openapi`. */
  readonly wire?: RestWire | undefined
}

// oxlint-disable-next-line typescript/no-explicit-any -- Spec: a service of any resource, as `AnyResource` holds one.
export type AnyService = ResourceService<any, any, any, any, any>

export type PageSourceLike<T, F> = {
  key: readonly unknown[]
  getId(item: T): string
  capabilities: SourceCapabilities
  fetchPage(
    request: { filter: F; sort: readonly SortSpec[]; size: number; position: PagePosition },
    context: { signal: AbortSignal },
  ): Promise<Page<T>>
  fetchTotal?(filter: F, context: { signal: AbortSignal }): Promise<number>
}

export function isPagePosition(position: PagePosition): position is { page: number } {
  return "page" in position
}

export type ListenerTarget = Pick<EventTarget, "addEventListener" | "removeEventListener">

/** What a browser side effect hooks into, for `attach`. Call it from an effect; it returns the detach. */
export type AttachContext = {
  router?: RouterAdapter | undefined
  session?: Session | undefined
  /** Where it listens for browser events. Default the page's window. */
  target?: ListenerTarget | undefined
  /** Resolves true to leave unsaved changes. */
  ask?: (() => Promise<boolean>) | undefined
}

/** Tells a router passed alone, as before `attach` took an `AttachContext`, from a context. */
export const isRouterAdapter = (value: object): value is RouterAdapter =>
  "navigate" in value && isFunction(value.navigate)

/** Tells an event target passed alone, as before `attach` took an `AttachContext`, from a context. */
export const isListenerTarget = (value: object): value is ListenerTarget =>
  "addEventListener" in value && isFunction(value.addEventListener)
