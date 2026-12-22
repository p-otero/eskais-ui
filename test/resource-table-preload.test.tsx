import { renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { describe, expect, test } from "vitest"

import { preloadTable } from "@/components/ui/resource-table-preload"
import { createDataClient, DataProvider } from "@/components/ui/server-data"
import { useServerInfinite, useServerPage } from "@/components/ui/use-server-data"
import { arraySource } from "@/lib/array-source"
import type { PageRequest, PageSource } from "@/lib/page-source"

type Row = { id: number }

const firstPage: PageRequest<Record<string, unknown>> = { filter: {}, sort: [], size: 2, position: { page: 1 } }
const none = { savedViews: false, columnMenu: false, exports: false }
const noActions = { menu: false, selection: false, agents: false }

describe("preloadTable", () => {
  test("asks for the first page before the table renders, and the table's query takes it from the cache", async () => {
    const source = arraySource<Row>([{ id: 1 }, { id: 2 }, { id: 3 }])
    let reads = 0
    const counted = {
      ...source,
      fetchPage: (...args: Parameters<typeof source.fetchPage>) => {
        reads += 1
        return source.fetchPage(...args)
      },
    }
    const client = createDataClient({ retryDelay: 0 })
    preloadTable({ hydrating: false, client, source: counted, request: firstPage, tools: none, actions: noActions })
    expect(reads).toBe(1)

    const wrapper = ({ children }: { children: ReactNode }) => <DataProvider client={client}>{children}</DataProvider>
    const { result } = renderHook(() => useServerPage(counted, firstPage), { wrapper })
    await waitFor(() => {
      expect(result.current.items.map((row) => row.id)).toEqual([1, 2])
    })
    expect(reads).toBe(1)
  })

  test("asks once, however many renders run before the page is here", () => {
    const source = arraySource<Row>([{ id: 1 }])
    let reads = 0
    const counted = {
      ...source,
      fetchPage: (...args: Parameters<typeof source.fetchPage>) => {
        reads += 1
        return source.fetchPage(...args)
      },
    }
    const client = createDataClient({ retryDelay: 0 })
    for (let render = 0; render < 3; render++)
      preloadTable({ hydrating: false, client, source: counted, request: firstPage, tools: none, actions: noActions })
    expect(reads).toBe(1)
  })

  test("asks a cursor source, whose pages add up, as its table reads it: once, not once per kind of query", async () => {
    let reads = 0
    const source: PageSource<Row, Record<string, unknown>> = {
      key: ["preload-cursor"],
      getId: (row) => String(row.id),
      capabilities: { position: "cursor", total: "none" },
      fetchPage: () => {
        reads += 1
        return Promise.resolve({ items: [{ id: 1 }], nextCursor: null })
      },
    }
    const request = { ...firstPage, position: { cursor: null, direction: "forward" as const } }
    const client = createDataClient({ retryDelay: 0 })
    preloadTable({ hydrating: false, client, source, request, tools: none })
    const wrapper = ({ children }: { children: ReactNode }) => <DataProvider client={client}>{children}</DataProvider>
    const { result } = renderHook(() => useServerInfinite(source, { filter: {}, sort: [], size: 2 }), { wrapper })
    await waitFor(() => {
      expect(result.current.items.map((row) => row.id)).toEqual([1])
    })
    expect(reads).toBe(1)
  })
})
