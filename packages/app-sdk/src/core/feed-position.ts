import { CursorDirection } from "./constants.ts"
import type { Page, PagePosition } from "./contracts.ts"

/** Where an endless list starts: the first page, or no cursor yet. */
export const firstPosition = (cursor: boolean): PagePosition =>
  cursor ? { cursor: null, direction: CursorDirection.forward } : { page: 1 }

/** Where the page after `page` starts, the last of `pages`, or `undefined` when there are no more. */
export function nextPosition<T>(
  page: Page<T>,
  pages: readonly Page<T>[],
  size: number,
  cursor: boolean,
): PagePosition | undefined {
  if (cursor) {
    if (page.nextCursor === undefined || page.nextCursor === null || page.hasMore === false) return undefined
    return { cursor: page.nextCursor, direction: CursorDirection.forward }
  }
  const read = pages.reduce((sum, entry) => sum + entry.items.length, 0)
  const more = page.hasMore ?? (page.total === undefined ? page.items.length >= size : read < page.total)
  return more ? { page: pages.length + 1 } : undefined
}
