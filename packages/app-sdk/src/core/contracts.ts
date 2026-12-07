import type {
  CursorDirection,
  FileFormat,
  PagePositionKind,
  SortDirection,
  TargetKind,
  TotalKind,
} from "./constants.ts"
import { isFunction } from "./guards.ts"
import type { RouterAdapter } from "../navigation/router.ts"
import type { Session } from "../session/session.ts"

export type CallContext = {
  signal: AbortSignal
  session?: Session | undefined
  /** The same on every retry of one submit, for an `Idempotency.key` write: send it as `Idempotency-Key`. */
  idempotencyKey?: string | undefined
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
  bulkByQuery?: boolean
}

export type ExportResult = { download: string } | { job: string }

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
  export?(query: Query<F>, format: FileFormat, context: CallContext): Promise<ExportResult>
  /** The version of the copy it's given, as it was read, never the server's current one: a form sends it back. */
  versionOf?(row: T): Version | undefined
}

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
