import { QueryClient } from "@tanstack/react-query"
import { act, renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { describe, expect, test } from "vitest"

import { data, defineApp, defineResource, memoryService, SortDirection, textField, type Page } from "../../src/index.ts"
import { holdNewRows } from "../../src/refresh/new-rows.ts"
import { NewRows } from "../../src/core/constants.ts"
import { refreshPolicy } from "../../src/entry/blocks.ts"
import { DataLayer, useResourceList } from "../../src/react/index.ts"
import { heldRead, newRowsOf } from "../../src/react/new-rows.ts"
import { invalidateResource } from "../../src/react/index.ts"
import { refreshOptions } from "../../src/react/polling.ts"
import { isFunction } from "../../src/core/guards.ts"
import { backoffice } from "../fixtures.ts"
import { spanish } from "../fixtures/locales.ts"
import { z } from "zod"

type Row = { id: number; name: string }
const idOf = (row: Row) => String(row.id)
const page = (items: Row[], total?: number): Page<Row> => ({ items, ...(total === undefined ? {} : { total }) })

describe("holdNewRows", () => {
  test("rows on screen keep their place and take the new values; new rows wait", () => {
    const shown = page(
      [
        { id: 1, name: "a" },
        { id: 2, name: "b" },
        { id: 3, name: "c" },
      ],
      3,
    )
    const fresh = page(
      [
        { id: 9, name: "new" },
        { id: 2, name: "B" },
        { id: 1, name: "a" },
      ],
      4,
    )
    const held = holdNewRows(shown, fresh, idOf)
    expect(held.page.items).toEqual([
      { id: 1, name: "a" },
      { id: 2, name: "B" },
      { id: 3, name: "c" },
    ])
    expect(held.page.total).toBe(3)
    expect(held.added).toEqual([{ id: 9, name: "new" }])
  })

  test("without new rows, a row that's gone leaves and the rest stay in order", () => {
    const shown = page([
      { id: 1, name: "a" },
      { id: 2, name: "b" },
      { id: 3, name: "c" },
    ])
    const held = holdNewRows(
      shown,
      page([
        { id: 3, name: "C" },
        { id: 1, name: "a" },
      ]),
      idOf,
    )
    expect(held.page.items).toEqual([
      { id: 1, name: "a" },
      { id: 3, name: "C" },
    ])
    expect(held.added).toEqual([])
  })
})

describe("refresh policy", () => {
  test("a resource's policy and a list's own over it", () => {
    const service = memoryService(z.object({ id: z.number(), name: z.string() }), { rows: [] })
    const plain = defineResource<Row>()("plain", {
      one: "Row",
      other: "Rows",
      service,
      title: (row) => row.name,
      fields: {
        id: data(z.number()),
        name: textField(),
      },
    })
    expect(plain.refresh).toEqual({
      onFocus: false,
      onReconnect: true,
      interval: false,
      staleTime: 30_000,
      newRows: NewRows.hold,
    })
    const live = defineResource<Row>()("live", {
      one: "Row",
      other: "Rows",
      service,
      title: (row) => row.name,
      fields: {
        id: data(z.number()),
        name: textField(),
      },
      staleTime: 5_000,
      refresh: { onFocus: true, interval: 10_000 },
    })
    expect(live.staleTime).toBe(5_000)
    expect(refreshPolicy(live, { interval: false, newRows: NewRows.show })).toEqual({
      onFocus: true,
      onReconnect: true,
      interval: false,
      staleTime: 5_000,
      newRows: NewRows.show,
    })
    const options = refreshOptions(live.refresh)
    expect(options).toMatchObject({ staleTime: 5_000, refetchOnWindowFocus: true, refetchOnReconnect: true })
    const interval = options.refetchInterval
    expect(isFunction(interval) ? interval({}) : interval).toBe(10_000)
    expect(refreshOptions(refreshPolicy(live, { interval: false })).refetchInterval).toBe(false)
  })
})

describe("heldRead", () => {
  const resource = { key: "rows", idOf: (row: Row) => row.id, idKey: (id: number) => String(id) }
  const key = ["app-sdk", "rows", "page"]

  test("a first read shows as read, a reload holds new rows until they're applied", async () => {
    const client = new QueryClient()
    let rows = [{ id: 1, name: "a" }]
    const read = () => Promise.resolve(page(rows))
    const fetchHeld = () =>
      client.fetchQuery({
        queryKey: key,
        queryFn: () => heldRead(client, resource, key, NewRows.hold, read),
        staleTime: 0,
      })
    expect((await fetchHeld()).items).toEqual(rows)
    rows = [
      { id: 2, name: "b" },
      { id: 1, name: "A" },
    ]
    expect((await fetchHeld()).items).toEqual([{ id: 1, name: "A" }])
    expect(newRowsOf(client, key)).toBe(1)
  })

  test("a reload after this browser's own change, or with NewRows.show, shows every row", async () => {
    const client = new QueryClient()
    let rows = [{ id: 1, name: "a" }]
    const read = () => Promise.resolve(page(rows))
    const fetchWith = (newRows: NewRows) =>
      client.fetchQuery({ queryKey: key, queryFn: () => heldRead(client, resource, key, newRows, read), staleTime: 0 })
    await fetchWith(NewRows.hold)
    rows = [{ id: 2, name: "b" }, ...rows]
    expect((await fetchWith(NewRows.show)).items).toHaveLength(2)
    rows = [{ id: 3, name: "c" }, ...rows]
    await new Promise((resolve) => setTimeout(resolve, 2))
    await invalidateResource(client, { key: "rows", queryKey: ["app-sdk", "rows"] })
    expect((await fetchWith(NewRows.hold)).items).toHaveLength(3)
    expect(newRowsOf(client, key)).toBe(0)
  })
})

describe("useResourceList", () => {
  test("a background reload holds new rows behind showNewRows, and changed rows update in place", async () => {
    const { customers, customerService } = backoffice({ count: 3 })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const app = defineApp()
    const wrapper = ({ children }: { children: ReactNode }) => (
      <DataLayer locale={spanish} client={client} app={app} user={null}>
        {children}
      </DataLayer>
    )
    const { result } = renderHook(() => useResourceList(customers), { wrapper })
    await waitFor(() => expect(result.current.rows).toHaveLength(3))
    const before = result.current.rows.map((row) => row.id)
    const first = result.current.rows[0]!
    await customerService.create(
      { name: "Aaaa first", email: "a@a.test", countryId: 34, status: "active" },
      { signal: new AbortController().signal },
    )
    await customerService.update(first.id, { email: "changed@a.test" }, { signal: new AbortController().signal })
    await new Promise((resolve) => setTimeout(resolve, 2))
    act(() => result.current.refetch())
    await waitFor(() => expect(result.current.newRows).toBe(1))
    expect(result.current.rows.map((row) => row.id)).toEqual(before)
    expect(result.current.rows[0]?.email).toBe("changed@a.test")
    act(() => result.current.showNewRows())
    await waitFor(() => expect(result.current.rows).toHaveLength(4))
    expect(result.current.rows[0]?.name).toBe("Aaaa first")
    expect(result.current.newRows).toBe(0)
    expect(customers.defaultSort).toEqual([{ field: "name", direction: SortDirection.asc }])
  })
})
