import type { RestWire } from "../services/rest-wire.ts"
import type {
  ResourceAction,
  CursorDirection,
  ExportFormat,
  PagePositionKind,
  SortDirection,
  TargetKind,
  TotalKind,
} from "./constants.ts"
import { Operation } from "./constants.ts"
import type { HttpMethod } from "../services/http-method.ts"
import type { RouterAdapter } from "../navigation/router.ts"
import type { Errors } from "../errors/define-errors.ts"
import type { Session } from "../session/session.ts"
import { untilKnown } from "../session/until-known.ts"
import type { Relations } from "../resource/relations.ts"
import type { StandardSchema } from "../resource/standard-schema.ts"
import type { TenantTransport } from "../tenant/tenant.ts"
import type { AggregateQuery, AggregateResult } from "../metric/aggregate.ts"

export type CallContext = {
  signal: AbortSignal
  session?: Session | undefined
  /** The same on every retry of one submit, for an `Idempotency.key` write: send it as `Idempotency-Key`. */
  idempotencyKey?: string | undefined
  /** The app's router when the run comes from its screens: what a command navigates with. */
  router?: RouterAdapter | undefined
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
  /** The `DataLayer` passes its own: what a command navigates with. */
  router?: RouterAdapter | undefined
}

/** Runs `call` with the run's signal (its own when none is given) and session, through `errors` when given. */
export async function callWith<R>(
  run: RunOptions,
  operation: Operation,
  call: (context: CallContext) => Promise<R>,
): Promise<R> {
  const signal = run.signal ?? new AbortController().signal
  const { session, idempotencyKey, router } = run
  if (run.errors) return run.errors.run(call, { operation, signal, session, idempotencyKey, router })
  if (operation === Operation.query) await untilKnown(session, signal)
  return call({
    signal,
    session,
    ...(idempotencyKey === undefined ? {} : { idempotencyKey }),
    ...(router === undefined ? {} : { router }),
  })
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
  /** What the answer says over every row that matches, for a resource with a `summary`. */
  summary?: unknown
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

/** A call to an endpoint of the collection or of one record that isn't a create, an update or a delete. */
export type ServiceRequest = {
  method: HttpMethod
  /** After the service's base (`"{id}/approve"`), or the whole path when it starts with `/` or names an origin. */
  path: string
  /** What fills the `{name}`s of the path and of the base, each encoded as one segment. */
  values: Readonly<Record<string, unknown>>
  body?: unknown
  /** The answer is the record as it is now, read as an update's is. */
  record: boolean
}

/** What a service holds, as the resource it serves declares it: the record its fields say, and where its id is. */
export type ServedRecord<T> = {
  readonly schema: StandardSchema<unknown, T> | undefined
  /** The field with the id; none for one a function makes of several. */
  readonly idField: string | undefined
  idOf(row: T): unknown
  readonly relations: Relations
}

/** What a service reads, and where an action's `request` goes. */
export interface ServiceReads<T, Id = string, F = Record<string, unknown>> {
  capabilities: ResourceCapabilities
  list(query: Query<F>, context: CallContext): Promise<Page<T>>
  count?(filter: F, context: CountContext): Promise<number>
  get(id: Id, context: CallContext): Promise<T>
  getMany?(ids: readonly Id[], context: CallContext): Promise<T[]>
  restore?(target: Target<Id, F>, context: CallContext): Promise<void>
  /** Where an action's `request` goes, with the headers, tenant, version and errors of every other call. */
  request?(call: ServiceRequest, context: CallContext & { version?: Version | undefined }): Promise<unknown>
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
  /** Called by `defineResource` with what the service holds, so `memoryService({ rows })` needs no schema of its own. */
  serves?(record: ServedRecord<T>): void
}

export interface ResourceService<
  T,
  Id = string,
  F = Record<string, unknown>,
  Create = Partial<T>,
  Update = Partial<T>,
> extends ServiceReads<T, Id, F> {
  /** Without it the resource refuses `create`, as without `update` and `remove`: a block that writes doesn't compile. */
  create?(input: Create, context: CallContext): Promise<T>
  update?(id: Id, patch: Update, context: CallContext & { version?: Version | undefined }): Promise<T>
  /** `version` is given only when one record of a versioned resource is removed. */
  remove?(target: Target<Id, F>, context: CallContext & { version?: Version | undefined }): Promise<void>
}

/** The verbs a service writes with. */
export type ServiceWrite = typeof ResourceAction.create | typeof ResourceAction.update | typeof ResourceAction.remove

/** A service with every write: `restService`, `springService` and `memoryService` give one. */
export type WritableService<
  T,
  Id = string,
  F = Record<string, unknown>,
  Create = Partial<T>,
  Update = Partial<T>,
> = ResourceService<T, Id, F, Create, Update> & Required<Pick<ResourceService<T, Id, F, Create, Update>, ServiceWrite>>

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
