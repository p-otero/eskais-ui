import { CursorDirection, PagePositionKind } from "../core/constants.ts"
import type { CallContext, PagePosition, SortSpec } from "../core/contracts.ts"
import type { Resource } from "./resource-types.ts"

/** How many rows `listAll` and `useResourceOptions` read by default before they stop. */
export const listAllMax = 1000

export type ListAllOptions<F> = {
  filter?: Partial<F>
  search?: string
  /** Default the resource's `defaultSort`. */
  sort?: readonly SortSpec[]
  /** The most rows it reads; past it, `truncated` is true. Default `listAllMax`. */
  max?: number
  /** Default the service's `maxPageSize`, else 100. */
  pageSize?: number
}

export type ListAll<T> = { rows: T[]; truncated: boolean }

/**
 * Every row that matches, a page at a time (by page number or cursor, as the service reads), up to `max`. For a small
 * resource read whole: a select's options, a filter's choices.
 */
export async function listAll<T, Id, F>(
  resource: Resource<T, Id, F>,
  context: CallContext,
  options: ListAllOptions<F> = {},
): Promise<ListAll<T>> {
  const max = Math.max(1, options.max ?? listAllMax)
  const capabilities = resource.service.capabilities
  const size = Math.min(options.pageSize ?? capabilities.maxPageSize ?? 100, max + 1)
  const byCursor = capabilities.position === PagePositionKind.cursor
  const filter = resource.filterOf({ ...options.filter })
  const rows: T[] = []
  let position: PagePosition = byCursor ? { cursor: null, direction: CursorDirection.forward } : { page: 1 }
  for (let pageNumber = 2; ; pageNumber += 1) {
    // oxlint-disable-next-line no-await-in-loop -- Perf: one page at a time, not to flood the server
    const page = await resource.service.list(
      { filter, search: options.search, sort: options.sort ?? resource.defaultSort, size, position },
      context,
    )
    rows.push(...page.items)
    if (rows.length > max) return { rows: rows.slice(0, max), truncated: true }
    const next = byCursor ? page.nextCursor : undefined
    const more = byCursor
      ? next !== undefined && next !== null && page.hasMore !== false
      : (page.hasMore ?? (page.total === undefined ? page.items.length === size : rows.length < page.total))
    if (!more || page.items.length === 0) return { rows, truncated: false }
    position = byCursor ? { cursor: next ?? null, direction: CursorDirection.forward } : { page: pageNumber }
  }
}
