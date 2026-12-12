import { CursorDirection, PagePositionKind } from "../../core/constants.ts"
import type { CallContext, Page, PagePosition } from "../../core/contracts.ts"
import { aggregateRows, type AggregateResult, type AggregateSpec } from "../../metric/aggregate.ts"
import type { AnyService } from "./prefetch.ts"

/** How many rows the handler reads to compute an aggregate for a service without `aggregate`. */
export const aggregateRowsMax = 10_000

/**
 * Reads every row the query matches, a page at a time, keeps those `readable` allows, and computes the aggregate over
 * them; past `max` rows the answer says `truncated`.
 */
export async function aggregateByReading(
  service: AnyService,
  query: { filter: unknown; search?: string | undefined },
  spec: AggregateSpec,
  context: CallContext,
  readable: (row: unknown) => boolean,
  max = aggregateRowsMax,
): Promise<AggregateResult> {
  const capabilities = service.capabilities
  const size = capabilities.maxPageSize ?? 100
  const byCursor = capabilities.position === PagePositionKind.cursor
  const rows: unknown[] = []
  let position: PagePosition = byCursor ? { cursor: null, direction: CursorDirection.forward } : { page: 1 }
  let truncated = false
  for (let next = 2; ; next += 1) {
    // oxlint-disable-next-line no-await-in-loop -- Perf: one page at a time, not to flood the backend
    const page: Page<unknown> = await service.list(
      { filter: query.filter, search: query.search, sort: [], size, position },
      context,
    )
    rows.push(...page.items.filter(readable))
    if (rows.length > max) {
      truncated = true
      break
    }
    const cursor = byCursor ? page.nextCursor : undefined
    const more = byCursor
      ? cursor !== undefined && cursor !== null && page.hasMore !== false
      : (page.hasMore ?? page.items.length === size)
    if (!more || page.items.length === 0) break
    position = byCursor ? { cursor: cursor ?? null, direction: CursorDirection.forward } : { page: next }
  }
  const result = aggregateRows(rows.slice(0, max), { ...spec, filter: {} })
  return truncated ? { ...result, truncated } : result
}
