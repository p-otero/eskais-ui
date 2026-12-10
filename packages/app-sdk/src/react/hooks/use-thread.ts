"use client"

import { useInfiniteQuery, useQueryClient, type InfiniteData } from "@tanstack/react-query"
import { useMemo, useState } from "react"

import { CursorDirection } from "../../core/constants.ts"
import type { Page, PagePosition } from "../../core/contracts.ts"
import { toServiceError, type ServiceError } from "../../core/errors.ts"
import type { Allowed } from "../../core/refusal.ts"
import type { Thread, ThreadMessage, ThreadMessageKind, ThreadPost, ThreadPosted } from "../../thread/thread.ts"
import { sessionScope } from "../../session/scope.ts"
import { useDataLayer } from "../data-layer.tsx"
import { threadKey } from "../keys.ts"
import { invalidateResource, writeRow } from "./use-resource.ts"

export type ThreadHookOptions<P> = {
  /** The record, for permission rules that read it. */
  row?: P | undefined
  /** Messages per read. Default 30. */
  size?: number
  enabled?: boolean
}

export type ThreadState<P> = {
  /** Oldest first, as a conversation reads. */
  messages: ThreadMessage[]
  /** `thread.checkRead(row)`, its reason in the `DataLayer`'s locale; nothing is read while refused. */
  allowed: Allowed
  /** `thread.check(kind, row)` for each of the thread's kinds. */
  can(kind: ThreadMessageKind): Allowed
  hasMore: boolean
  /** Reads older messages; does nothing while a page is loading or when there's none. */
  loadMore(): void
  isLoading: boolean
  isLoadingMore: boolean
  error: ServiceError | undefined
  refetch(): void
  /**
   * Posts through `thread.post`, then adds the message to the conversation and, when the answer holds the record,
   * updates it in every cached copy and refreshes the resource's lists. Rejects as `thread.post` does.
   */
  post(input: ThreadPost): Promise<ThreadPosted<P>>
  isPosting: boolean
}

type Pages = InfiniteData<Page<ThreadMessage>, PagePosition>

const firstPosition = (cursor: boolean): PagePosition =>
  cursor ? { cursor: null, direction: CursorDirection.forward } : { page: 1 }

function nextPosition(page: Page<ThreadMessage>, pages: readonly Page<ThreadMessage>[], size: number, cursor: boolean) {
  if (cursor) {
    if (page.nextCursor === undefined || page.nextCursor === null || page.hasMore === false) return undefined
    return { cursor: page.nextCursor, direction: CursorDirection.forward }
  }
  const read = pages.reduce((sum, entry) => sum + entry.items.length, 0)
  const more = page.hasMore ?? (page.total === undefined ? page.items.length >= size : read < page.total)
  return more ? { page: pages.length + 1 } : undefined
}

const timeOf = (message: ThreadMessage) => new Date(message.at).getTime()

function inOrder(pages: readonly Page<ThreadMessage>[]): ThreadMessage[] {
  const seen = new Map<string, ThreadMessage>()
  for (const page of pages) for (const message of page.items) if (!seen.has(message.id)) seen.set(message.id, message)
  return [...seen.values()].toReversed().toSorted((a, b) => timeOf(a) - timeOf(b))
}

/**
 * A record's conversation, read page by page from the thread's source once the session may see the record, and its
 * composer's post.
 */
export function useThread<P, Id, F>(
  thread: Thread<P, Id, F>,
  id: Id,
  options: ThreadHookOptions<P> = {},
): ThreadState<P> {
  const { session, errors, labels } = useDataLayer()
  const client = useQueryClient()
  const [posting, setPosting] = useState(0)
  const resource = thread.resource
  const size = options.size ?? 30
  const cursor = thread.options.source.cursor === true
  const allowed = thread.checkRead(options.row, { session, notAllowed: labels.thread.notAllowedRead })
  const enabled = options.enabled !== false && allowed === true
  const queryKey = threadKey(resource, thread.id, resource.idKey(id), sessionScope(session), size)
  const result = useInfiniteQuery<Page<ThreadMessage>, Error, Pages, readonly unknown[], PagePosition>({
    queryKey,
    initialPageParam: firstPosition(cursor),
    queryFn: (context) =>
      thread.read(
        id,
        { size, position: context.pageParam },
        { session, errors, signal: context.signal, row: options.row },
      ),
    getNextPageParam: (page, pages) => nextPosition(page, pages, size, cursor),
    retry: false,
    enabled,
    staleTime: resource.staleTime,
  })
  const pages = result.data?.pages
  const { hasNextPage, isFetchingNextPage, fetchNextPage, refetch } = result
  const messages = useMemo(() => inOrder(pages ?? []), [pages])
  return {
    messages,
    allowed,
    can: (kind) => thread.check(kind, options.row, { session, notAllowed: labels.thread.notAllowed }),
    hasMore: hasNextPage,
    loadMore: () => {
      if (hasNextPage && !isFetchingNextPage) void fetchNextPage()
    },
    isLoading: enabled && result.isPending,
    isLoadingMore: isFetchingNextPage,
    error: result.error === null ? undefined : toServiceError(result.error),
    refetch: () => void refetch(),
    isPosting: posting > 0,
    post(input) {
      const settle = () => {
        setPosting((count) => count - 1)
      }
      const sent = thread.post(id, input, {
        session,
        errors,
        row: options.row,
        notAllowed: labels.thread.notAllowed,
      })
      setPosting((count) => count + 1)
      return sent.then(
        (posted) => {
          settle()
          client.setQueryData<Pages>(queryKey, (data) => {
            const [first, ...rest] = data?.pages ?? []
            if (!data || !first) return data
            return { ...data, pages: [{ ...first, items: [posted.message, ...first.items] }, ...rest] }
          })
          if (posted.record !== undefined) {
            writeRow(client, resource, posted.record, { scope: sessionScope(session) })
            void invalidateResource(client, resource)
          }
          return posted
        },
        (error: unknown) => {
          settle()
          throw error
        },
      )
    },
  }
}
