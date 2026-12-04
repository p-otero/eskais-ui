import type {
  CursorDirection,
  FileFormat,
  PagePositionKind,
  SortDirection,
  TargetKind,
  TotalKind,
} from "./constants.ts"
import type { Session } from "../session/session.ts"

export type CallContext = {
  signal: AbortSignal
  session?: Session | undefined
  /**
   * One key for a write's submit, the same on every retry of it, when it's declared `Idempotency.key`: send it as the
   * `Idempotency-Key` header (`restService` does) so the server runs it once.
   */
  idempotencyKey?: string | undefined
}

export type SortSpec = { field: string; direction: SortDirection }

export type PagePosition = { page: number } | { cursor: string | null; direction: CursorDirection }

export type Query<F = Record<string, unknown>> = {
  filter: F
  search?: string | undefined
  sort: readonly SortSpec[]
  size: number
  position: PagePosition
  /**
   * Relations the screen shows (`customer`, `tags`), so a server that can embeds them in the page (a JOIN, Prisma's
   * `include`, Mongo's `$lookup`). Services may ignore it: the rest is read in batches.
   */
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
  /** The most ids one `getMany` takes (Firestore's `in` 30, DynamoDB's BatchGetItem 100); unlimited by default. */
  batchSize?: number
  /** Sorts by a related record's field (`sort=customer.name`), like a JOIN does; off by default. */
  relationSort?: boolean
}

export type Version = string | number

export type Target<Id, F> =
  | { kind: typeof TargetKind.ids; ids: readonly Id[] }
  | { kind: typeof TargetKind.query; filter: F; search?: string | undefined; except: readonly Id[] }

export type ResourceCapabilities = SourceCapabilities & {
  /** It can't write: `create`, `update`, `remove`, `restore` and `import` are refused. `readOnlyService` sets it. */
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
  count?(filter: F, context: CallContext): Promise<number>
  get(id: Id, context: CallContext): Promise<T>
  getMany?(ids: readonly Id[], context: CallContext): Promise<T[]>
  create(input: Create, context: CallContext): Promise<T>
  update(id: Id, patch: Update, context: CallContext & { version?: Version | undefined }): Promise<T>
  /** `version` is the removed record's, when one record is removed and its resource is versioned. */
  remove(target: Target<Id, F>, context: CallContext & { version?: Version | undefined }): Promise<void>
  restore?(target: Target<Id, F>, context: CallContext): Promise<void>
  export?(query: Query<F>, format: FileFormat, context: CallContext): Promise<ExportResult>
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
