"use client"

import { useQueryClient } from "@tanstack/react-query"
import { useEffect, useState, useSyncExternalStore } from "react"

import type { ServiceError } from "../../core/errors.ts"
import type { Decision } from "../../core/decision.ts"
import type { Thread, ThreadMessage, ThreadMessageKind, ThreadPost, ThreadPosted } from "../../thread/thread.ts"
import { useDataLayer } from "../data-layer.tsx"
import { createThreadBinding, type ThreadBindingInputs } from "../thread-controller.ts"
import { threadLabelsOf } from "../../i18n/thread-messages.ts"

export type UseThreadOptions<P> = {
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
  decision: Decision
  /** `thread.check(kind, row)` for each of the thread's kinds. */
  can(kind: ThreadMessageKind): Decision
  hasMore: boolean
  /** Reads older messages; does nothing while a page is loading or when there's none. */
  loadMore(): void
  isLoading: boolean
  isLoadingMore: boolean
  error: ServiceError | undefined
  refetch: () => void
  /**
   * Posts through `thread.post`, then adds the message to the conversation and, when the answer holds the record,
   * updates it in every cached copy and refreshes the resource's lists. Rejects as `thread.post` does.
   */
  post(input: ThreadPost): Promise<ThreadPosted<P>>
  isPending: boolean
}

/**
 * A record's conversation, read page by page from the thread's source once the session may see the record, and its
 * composer's post.
 */
export function useThread<P, Id, F>(
  thread: Thread<P, Id, F>,
  id: Id,
  options: UseThreadOptions<P> = {},
): ThreadState<P> {
  const layer = useDataLayer()
  const labels = threadLabelsOf(layer.locale)
  const client = useQueryClient()
  const enabled = options.enabled !== false
  const [binding] = useState(() =>
    createThreadBinding(thread, id, {
      client,
      row: options.row,
      size: options.size,
      enabled,
      session: layer.session,
      errors: layer.errors,
      labels,
      autoStart: false,
    }),
  )
  const inputs: ThreadBindingInputs<P, Id, F> = {
    thread,
    id,
    row: options.row,
    size: options.size,
    enabled,
    session: layer.session,
    errors: layer.errors,
    labels,
  }
  useEffect(() => layer.scope.register(binding.controller), [layer.scope, binding])
  useEffect(() => {
    binding.sync({
      thread,
      id,
      row: options.row,
      size: options.size,
      enabled,
      session: layer.session,
      errors: layer.errors,
      labels,
    })
  }, [binding, thread, id, options.row, options.size, enabled, layer.session, layer.errors, labels])
  useSyncExternalStore(binding.controller.subscribe, binding.controller.getState, binding.controller.getServerState)
  const snapshot = binding.snapshotFor(inputs)
  return {
    ...snapshot,
    can: binding.controller.can,
    loadMore: binding.controller.loadMore,
    refetch: binding.controller.refetch,
    post: binding.controller.post,
  }
}
