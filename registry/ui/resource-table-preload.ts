"use client"

import type { QueryClient } from "@tanstack/react-query"

import { preloadTableActions } from "@/components/ui/resource-table-actions"
import { preloadTableTools } from "@/components/ui/resource-table-tools"
import { startRows } from "@/components/ui/server-data-queries"
import { preloadFilterUi, type ServerDataTableFilterUi } from "@/components/ui/server-data-table-parts"
import type { PageRequest, PageSource } from "@/lib/page-source"

type TablePreload<T, F> = {
  client: QueryClient
  source: PageSource<T, F>
  request: PageRequest<F>
  tools: Parameters<typeof preloadTableTools>[0]
  actions?: Parameters<typeof preloadTableActions>[0]
  filterUi?: ServerDataTableFilterUi
  /** From `useHydrating`: the table's own query asks once it commits. */
  hydrating: boolean
}

// Perf: a table's query starts only once it commits, and its parts once each renders. The first render asks for all of
// them at once.
/** Starts a table's first page and the parts it declares. */
function preloadTable<T, F>({ client, source, request, tools, actions, filterUi, hydrating }: TablePreload<T, F>) {
  preloadTableTools(tools)
  if (actions) preloadTableActions(actions)
  if (filterUi) preloadFilterUi(filterUi)
  if (!hydrating) startRows(client, source, request)
}

export { preloadTable }
