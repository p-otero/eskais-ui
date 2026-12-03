import type {
  CursorDirection,
  FileFormat,
  PagePositionKind,
  SortDirection,
  TargetKind,
  TotalKind,
} from "./constants.ts"
import type { Session } from "./session.ts"

/** Passed to every service call: a signal that aborts a stale request, and who is asking. */
export type CallContext = {
  signal: AbortSignal
  session?: Session | undefined
}

export type SortSpec = { field: string; direction: SortDirection }

export type PagePosition = { page: number } | { cursor: string | null; direction: CursorDirection }

/** One read of a list: the filter, free text, sort, page size and position. */
export type Query<F = Record<string, unknown>> = {
  filter: F
  search?: string | undefined
  sort: readonly SortSpec[]
  size: number
  position: PagePosition
}

/** A page of rows, the same shape as Eskais UI's `PageResult`. */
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
}

/** An etag, a version column, an `updatedAt`… */
export type Version = string | number

/** Which rows a bulk operation reaches: a list of ids, or every row a filter matches but `except`. */
export type Target<Id, F> =
  | { kind: typeof TargetKind.ids; ids: readonly Id[] }
  | { kind: typeof TargetKind.query; filter: F; search?: string | undefined; except: readonly Id[] }

export type ResourceCapabilities = SourceCapabilities & {
  /** Soft delete with restore. */
  restore?: boolean
  /** Sends and checks a version on update (conflicts). */
  versioned?: boolean
  /** Bulk operations take a query, not only ids. */
  bulkByQuery?: boolean
}

export type ExportResult = { download: string } | { job: string }

/** Where a resource's data comes from and goes to. Implement it, or use an adapter. */
export interface ResourceService<
  T,
  Id = string,
  F = Record<string, unknown>,
  Create = Partial<T>,
  Update = Partial<T>,
> {
  capabilities: ResourceCapabilities
  list(query: Query<F>, context: CallContext): Promise<Page<T>>
  count?(filter: F, context: CallContext): Promise<number>
  get(id: Id, context: CallContext): Promise<T>
  getMany?(ids: readonly Id[], context: CallContext): Promise<T[]>
  create(input: Create, context: CallContext): Promise<T>
  update(id: Id, patch: Update, context: CallContext & { version?: Version | undefined }): Promise<T>
  remove(target: Target<Id, F>, context: CallContext): Promise<void>
  restore?(target: Target<Id, F>, context: CallContext): Promise<void>
  export?(query: Query<F>, format: FileFormat, context: CallContext): Promise<ExportResult>
  versionOf?(row: T): Version | undefined
}

/** Eskais UI's `PageSource`, structurally: every resource's `source` fits `ServerDataTable`, `ServerList`… */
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
