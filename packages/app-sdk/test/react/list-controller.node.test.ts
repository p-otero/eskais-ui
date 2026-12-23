// Spec: @vitest-environment node

import { QueryClient } from "@tanstack/react-query"
import { afterEach, describe, expect, test, vi } from "vitest"
import { z } from "zod"

import {
  createSession,
  data,
  defineErrors,
  defineResource,
  defineView,
  memoryService,
  ResourceAction,
  serviceError,
  ServiceErrorKind,
  ServiceFailure,
  SortDirection,
  textField,
} from "../../src/index.ts"
import { NewRows, TotalKind } from "../../src/core/constants.ts"
import { createResourceList } from "../../src/react/list-controller.ts"
import { customerFields } from "../customer-fields.ts"
import { backoffice, customer, CustomerStatus, type Customer } from "../fixtures.ts"
import { allowed, denied } from "../decisions.ts"

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe("createResourceList (pure Node, no DOM)", () => {
  test("runs without window or document and covers paging, sorting, filtering, search and permissions", async () => {
    expect(typeof document).toBe("undefined")
    expect(typeof window).toBe("undefined")

    const { customers } = backoffice({ count: 40 })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const admin = createSession({ user: { id: 1, name: "Ana", roles: ["admin"] } })
    const view = defineView(customers)
    const list = createResourceList(customers, { client, session: admin, view })

    await list.settled()
    expect(list.getState().isLoading).toBe(false)
    expect(list.getState().rows).toHaveLength(25)
    expect(list.getState().total).toEqual({ kind: TotalKind.exact, value: 40 })

    const firstSnap = list.getState()
    expect(list.getState()).toBe(firstSnap)

    list.setState({ page: 2 })
    await list.settled()
    expect(list.getState().rows).toHaveLength(15)
    expect(list.getState().state.page).toBe(2)

    view.setFilter("status", CustomerStatus.blocked)
    await list.settled()
    expect(list.getState().rows.length).toBeGreaterThan(0)
    expect(list.getState().rows.every((row) => row.status === CustomerStatus.blocked)).toBe(true)

    view.setSort([{ field: "name", direction: SortDirection.desc }])
    await list.settled()
    const names = list.getState().rows.map((row) => row.name)
    const sorted = [...names].toSorted((a, b) => b.localeCompare(a))
    expect(names).toEqual(sorted)

    view.setSearch(names[0]!)
    await list.settled()
    expect(list.getState().rows.length).toBeGreaterThan(0)
    expect(list.getState().rows[0]?.name).toBe(names[0])

    list.dispose()
    expect(
      client
        .getQueryCache()
        .getAll()
        .every((query) => query.getObserversCount() === 0),
    ).toBe(true)
  })

  test("holds new rows on background reload and reveals them on showNewRows", async () => {
    const { customers, customerService } = backoffice({ count: 3 })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const list = createResourceList(customers, { client, refresh: { newRows: NewRows.hold } })

    await list.settled()
    expect(list.getState().rows).toHaveLength(3)
    const beforeIds = list.getState().rows.map((row) => row.id)

    await customerService.create(
      { name: "Aaaa newest", email: "new@a.test", countryId: 34, status: CustomerStatus.active },
      { signal: new AbortController().signal },
    )
    await new Promise((resolve) => setTimeout(resolve, 2))
    list.refetch()
    await list.settled()

    expect(list.getState().newRows).toBe(1)
    expect(list.getState().rows.map((row) => row.id)).toEqual(beforeIds)

    list.showNewRows()
    expect(list.getState().newRows).toBe(0)
    expect(list.getState().rows).toHaveLength(4)
    expect(list.getState().rows[0]?.name).toBe("Aaaa newest")

    list.dispose()
  })

  test("maps service errors stably across repeated reads and stops notifications on dispose", async () => {
    const rowSchema = z.object({ id: z.number(), name: z.string() })
    type Row = z.infer<typeof rowSchema>
    let reads = 0
    const base = memoryService<Row, number>(rowSchema, { rows: [{ id: 1, name: "One" }] })
    const resource = defineResource("errored", {
      one: "Row",
      other: "Rows",
      service: {
        ...base,
        list: (query, context) => {
          reads += 1
          if (reads === 2) {
            return Promise.reject(new ServiceFailure(serviceError(ServiceErrorKind.server, "Down", { status: 500 })))
          }
          return base.list(query, context)
        },
      },
      title: (row) => row.name,
      fields: {
        id: data(z.number()),
        name: textField(),
      },
    })

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const list = createResourceList(resource, { client, errors: defineErrors({ retry: { attempts: 0 } }) })
    const notifications = vi.fn()
    list.subscribe(notifications)

    await list.settled()
    expect(reads).toBe(1)
    expect(list.getState().rows).toHaveLength(1)

    list.refetch()
    await list.settled()
    expect(reads).toBe(2)
    const errored = list.getState()
    expect(errored.error?.kind).toBe(ServiceErrorKind.server)
    expect(list.getState()).toBe(errored)

    const beforeDispose = notifications.mock.calls.length
    list.dispose()
    list.setState({ page: 2 })
    expect(notifications).toHaveBeenCalledTimes(beforeDispose)
    expect(
      client
        .getQueryCache()
        .getAll()
        .every((query) => query.getObserversCount() === 0),
    ).toBe(true)
  })

  test("walks 16 screen states in Node with typed summary and permission checks", async () => {
    const { customerService } = backoffice({ count: 40 })
    const summarySchema = z.object({ count: z.number() })
    const customers = defineResource<Customer>()("customers-matrix", {
      one: "Customer",
      other: "Customers",
      schema: customer,
      service: {
        ...customerService,
        list: async (query, context) => {
          const page = await customerService.list(query, context)
          return { ...page, summary: { count: page.total ?? page.items.length } }
        },
      },
      title: (row) => row.name,
      fields: customerFields,
      can: { create: ({ has }) => has("customers.create") || { allowed: false, reason: "Admins only" } },
      summary: { schema: summarySchema },
    })

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const admin = createSession({ user: { id: 1, name: "Ana" }, permissions: ["customers.create"] })
    const viewer = createSession({ user: { id: 2, name: "Leo" } })
    const list = createResourceList(customers, { client, session: admin })

    const states: {
      filter: Partial<{ status: (typeof CustomerStatus)[keyof typeof CustomerStatus] }>
      size: number
      page: number
      direction: SortDirection
    }[] = []
    for (const status of [undefined, CustomerStatus.active] as const) {
      for (const size of [10, 25]) {
        for (const page of [1, 2]) {
          for (const direction of [SortDirection.asc, SortDirection.desc]) {
            states.push({ filter: status === undefined ? {} : { status }, size, page, direction })
          }
        }
      }
    }
    expect(states).toHaveLength(16)

    await states.reduce(async (previous, next) => {
      await previous
      list.setState({
        filter: next.filter,
        size: next.size,
        page: next.page,
        sort: [{ field: "name", direction: next.direction }],
      })
      await list.settled()
      const snap = list.getState()
      expect(snap.isLoading).toBe(false)
      expect(snap.summary?.count).toBe(snap.total.kind === TotalKind.exact ? snap.total.value : undefined)
      expect(next.filter.status === undefined || snap.rows.every((row) => row.status === next.filter.status)).toBe(true)
    }, Promise.resolve())

    expect(customers.check(ResourceAction.create, undefined, { session: admin })).toEqual(allowed)
    expect(customers.check(ResourceAction.create, undefined, { session: viewer })).toEqual(denied("Admins only"))

    list.dispose()
  })
})
