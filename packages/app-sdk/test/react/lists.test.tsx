import { QueryClient } from "@tanstack/react-query"
import { act, renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test, vi } from "vitest"
import { z } from "zod"

import {
  data,
  defineApp,
  defineResource,
  memoryService,
  numberField,
  PagePositionKind,
  textField,
  type CallContext,
  type Page,
  type Query,
  type ResourceService,
} from "../../src/index.ts"
import { listAll } from "../../src/resource/list-all.ts"
import { DataLayer, useResourceCount, useResourceMutations, useResourceOptions } from "../../src/react/index.ts"
import { customerFields } from "../customer-fields.ts"
import { backoffice, customer, CustomerStatus, signal, type Customer } from "../fixtures.ts"

function layer() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const user = { name: "Ana" }
  function wrapper({ children }: { children: ReactNode }) {
    return (
      <DataLayer client={client} app={defineApp()} user={user}>
        {children}
      </DataLayer>
    )
  }
  return { client, wrapper }
}

afterEach(() => {
  vi.restoreAllMocks()
})

type User = { id: number; name: string; role: string }
const userSchema = z.object({ id: z.number(), name: z.string(), role: z.string() })
const people: User[] = Array.from({ length: 23 }, (_, index) => ({
  id: index + 1,
  name: `Person ${String(index + 1).padStart(2, "0")}`,
  role: index % 3 === 0 ? "viewer" : "member",
}))

function counted<T, Id, F>(service: ResourceService<T, Id, F>) {
  const queries: Query<F>[] = []
  return {
    queries,
    service: {
      ...service,
      capabilities: { ...service.capabilities, maxPageSize: 5 },
      list(query: Query<F>, context: CallContext): Promise<Page<T>> {
        queries.push(query)
        return service.list(query, context)
      },
    },
  }
}

describe("listAll", () => {
  test("reads every page of the service's largest size", async () => {
    const { service, queries } = counted(memoryService<User, number>(userSchema, { rows: people }))
    const users = defineResource("people", {
      one: "Person",
      other: "People",
      service,
      title: (row) => row.name,
      fields: {
        id: data(z.number()),
        name: textField(),
        role: textField(),
      },
    })
    const all = await listAll(users, { signal: signal() }, { filter: { role: "member" } })
    expect(all.truncated).toBe(false)
    expect(all.rows).toHaveLength(15)
    expect(queries.map((query) => query.size)).toEqual([5, 5, 5])
  })

  test("stops at max and says the rows are truncated", async () => {
    const users = defineResource("people", {
      one: "Person",
      other: "People",
      service: memoryService<User, number>(userSchema, { rows: people }),
      title: (row) => row.name,
      fields: {
        id: data(z.number()),
        name: textField(),
        role: textField(),
      },
    })
    expect(await listAll(users, { signal: signal() }, { limit: 10 })).toMatchObject({ truncated: true })
    expect((await listAll(users, { signal: signal() }, { limit: 10 })).rows).toHaveLength(10)
  })

  test("follows cursors on a cursor service", async () => {
    const pages: Record<string, Page<User>> = {
      start: { items: people.slice(0, 2), nextCursor: "b" },
      b: { items: people.slice(2, 3), nextCursor: null },
    }
    const service: ResourceService<User, number> = {
      capabilities: { position: PagePositionKind.cursor },
      list: (query) =>
        Promise.resolve(pages["cursor" in query.position ? (query.position.cursor ?? "start") : "start"]!),
      get: () => Promise.reject(new Error("unused")),
      create: () => Promise.reject(new Error("unused")),
      update: () => Promise.reject(new Error("unused")),
      remove: () => Promise.reject(new Error("unused")),
    }
    const users = defineResource("people", {
      one: "Person",
      other: "People",
      service,
      title: (row) => row.name,
      fields: {
        id: data(z.number()),
        name: textField(),
        role: textField(),
      },
    })
    expect((await listAll(users, { signal: signal() })).rows.map((row) => row.id)).toEqual([1, 2, 3])
  })
})

describe("useResourceOptions", () => {
  test("gives every matching row as an option, labelled and valued as asked, cached for the next caller", async () => {
    const { service, queries } = counted(memoryService<User, number>(userSchema, { rows: people }))
    const users = defineResource("people", {
      one: "Person",
      other: "People",
      service,
      title: (row) => row.name,
      fields: {
        id: data(z.number()),
        name: textField(),
        role: textField(),
      },
    })
    const { wrapper } = layer()
    const { result } = renderHook(() => useResourceOptions(users, { filter: { role: "viewer" } }), { wrapper })
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    expect(result.current.options).toHaveLength(8)
    expect(result.current.options[0]).toEqual({ value: "1", label: "Person 01" })
    expect(result.current.truncated).toBe(false)
    const read = queries.length
    const again = renderHook(
      () => useResourceOptions(users, { filter: { role: "viewer" }, label: (row) => row.name.toUpperCase() }),
      { wrapper },
    )
    expect(again.result.current.options[0]?.label).toBe("PERSON 01")
    expect(queries).toHaveLength(read)
  })

  test("warns in development when it stops at max", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined)
    const users = defineResource("people", {
      one: "Person",
      other: "People",
      service: memoryService<User, number>(userSchema, { rows: people }),
      title: (row) => row.name,
      fields: {
        id: data(z.number()),
        name: textField(),
        role: textField(),
      },
    })
    const { wrapper } = layer()
    const { result } = renderHook(() => useResourceOptions(users, { limit: 4, value: (row) => row.name }), { wrapper })
    await waitFor(() => expect(result.current.truncated).toBe(true))
    expect(result.current.options.map((option) => option.value)).toHaveLength(4)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("useResourceOptions(people) stopped at 4 rows"))
  })
})

describe("useResourceCount", () => {
  test("a read of its own counts apart from the service's count, under its own key", async () => {
    const { customers } = backoffice()
    const since = vi.fn((filter: unknown) => Promise.resolve(filter === undefined ? -1 : 3))
    const { wrapper, client } = layer()
    const { result } = renderHook(
      () => useResourceCount(customers, { status: CustomerStatus.active }, { read: { key: "new", count: since } }),
      { wrapper },
    )
    await waitFor(() => expect(result.current.count).toBe(3))
    expect(since).toHaveBeenCalledWith({ status: CustomerStatus.active }, expect.anything())
    const keys = client
      .getQueryCache()
      .getAll()
      .map((query) => query.queryKey)
    expect(keys).toContainEqual([
      "app-sdk",
      "customers",
      "count",
      { status: CustomerStatus.active },
      [null, null],
      "new",
    ])
  })

  test("with the service's count it reads the cache entry a table's total uses", async () => {
    const { customerService } = backoffice()
    const count = vi.fn(() => Promise.resolve(12))
    const counting = defineResource<Customer>()("counted", {
      one: "Customer",
      other: "Customers",
      schema: customer,
      service: { ...customerService, count },
      title: (row) => row.name,
      fields: customerFields,
    })
    const { wrapper, client } = layer()
    const { result } = renderHook(() => useResourceCount(counting, { status: CustomerStatus.blocked }), { wrapper })
    await waitFor(() => expect(result.current.count).toBe(12))
    expect(client.getQueryData(["app-sdk", "counted", [null, null], "total", { status: CustomerStatus.blocked }])).toBe(
      12,
    )
  })
})

describe("useResourceMutations on a resource bound to a parent", () => {
  test("a create sends the parent's id", async () => {
    type Task = { id: number; projectId: number; title: string }
    const taskSchema = z.object({ id: z.number(), projectId: z.number(), title: z.string() })
    const projects = defineResource<{ id: number; name: string }>()("projects", {
      one: "Project",
      other: "Projects",
      service: memoryService(z.object({ id: z.number(), name: z.string() }), { rows: [{ id: 7, name: "Launch" }] }),
      title: (row) => row.name,
      fields: {
        id: data(z.number()),
        name: textField(),
      },
    })
    const service = memoryService<Task, number>(taskSchema, { rows: [] })
    const tasks = defineResource("tasks", {
      one: "Task",
      other: "Tasks",
      service,
      title: (row) => row.title,
      fields: {
        id: data(z.number()),
        projectId: numberField({ required: true }),
        title: textField(),
      },
      scope: { parent: projects, key: "projectId" },
    })
    const { wrapper } = layer()
    const { result } = renderHook(() => useResourceMutations(tasks.at(7)), { wrapper })
    await act(async () => {
      await result.current.create({ title: "Copy" })
    })
    expect(service.rows()).toEqual([expect.objectContaining({ projectId: 7, title: "Copy" })])
  })
})
