import { QueryClient } from "@tanstack/react-query"
import { act, renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { describe, expect, test, vi } from "vitest"
import { z } from "zod"

import {
  data,
  defineApp,
  defineErrors,
  defineResource,
  httpServiceError,
  memoryService,
  PagePositionKind,
  relationField,
  ServiceFailure,
  textField,
  type CallContext,
  type Errors,
  type ResourceService,
  type Session,
} from "../../src/index.ts"
import { isPagePosition, isRecord } from "../../src/entry/blocks.ts"
import { Operation, TargetKind } from "../../src/index.ts"
import { ValueType, TotalKind } from "../../src/core/constants.ts"
import {
  DataLayer,
  useResource,
  useResourceCount,
  useResourceList,
  useResourceMutations,
} from "../../src/react/index.ts"
import { useReauthenticate } from "../../src/react/entry/auth.ts"
import { useResourceFeed } from "../../src/react/entry/live.ts"
import { spanish } from "../fixtures/locales.ts"

type Note = { id: string; owner: string; text: string }
const note = z.object({ id: z.string(), owner: z.string(), text: z.string() })

const userOf = (session: Session | undefined) =>
  isRecord(session?.user) && typeof session.user.id === ValueType.string ? String(session.user.id) : "nobody"

const unused = () => Promise.reject(new Error("unused"))

type User = { id: string }

const signedIn = (id: string): User => ({ id })

function layer(options: { errors?: Errors } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  function wrapperFor(user: () => User | null) {
    return function wrapper({ children }: { children: ReactNode }) {
      return (
        <DataLayer
          locale={spanish}
          client={client}
          app={defineApp()}
          user={user()}
          {...(options.errors === undefined ? {} : { errors: options.errors })}
        >
          {children}
        </DataLayer>
      )
    }
  }
  return { client, wrapperFor }
}

function gate() {
  const handlers: { open?: () => void } = {}
  const opened = new Promise<void>((resolve) => {
    handlers.open = resolve
  })
  return { opened, open: () => handlers.open?.() }
}

const aborted = (signal: AbortSignal) =>
  new Promise<never>((_resolve, reject) => {
    signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true })
  })

describe("switching session", () => {
  test("a record and a count are read again with the new session only, never shown to the other user", async () => {
    const calls: string[] = []
    const record = async (operation: string, context: CallContext) => {
      await Promise.resolve()
      calls.push(`${userOf(context.session)}:${operation}`)
    }
    const service: ResourceService<Note, string> = {
      capabilities: { position: PagePositionKind.page, total: TotalKind.exact },
      list: unused,
      count: async (_filter, context) => {
        await record("count", context)
        return userOf(context.session).length
      },
      get: async (id, context) => {
        await record("get", context)
        return { id, owner: userOf(context.session), text: "" }
      },
      create: unused,
      update: unused,
      remove: unused,
    }
    const notes = defineResource("switch-notes", {
      one: "Note",
      other: "Notes",
      service,
      title: (row) => row.owner,
      fields: {
        id: data(z.string()),
        owner: textField(),
        text: textField(),
      },
    })
    const { wrapperFor } = layer()
    let user: User | null = signedIn("ana")
    const seen: string[] = []
    const { result, rerender } = renderHook(
      () => {
        const shown = { record: useResource(notes, "1"), count: useResourceCount(notes, {}) }
        if (shown.record.row) seen.push(`${user?.id ?? "nobody"}:${shown.record.row.owner}`)
        return shown
      },
      { wrapper: wrapperFor(() => user) },
    )
    await waitFor(() => expect(result.current.record.row?.owner).toBe("ana"))
    await waitFor(() => expect(result.current.count.count).toBe(3))

    const before = calls.length
    user = signedIn("luis")
    rerender()
    await waitFor(() => expect(result.current.record.row?.owner).toBe("luis"))
    await waitFor(() => expect(result.current.count.count).toBe(4))
    expect(calls.slice(before).toSorted()).toEqual(["luis:count", "luis:get"])
    expect(seen.filter((entry) => entry.split(":")[0] !== entry.split(":")[1])).toEqual([])

    const signedOut = calls.length
    user = null
    rerender()
    await waitFor(() => expect(result.current.record.row?.owner).toBe("nobody"))
    expect(calls.slice(signedOut).every((entry) => entry.startsWith("nobody:"))).toBe(true)
  })
})

describe("useResource with related records", () => {
  test("a caller that leaves doesn't cancel the record another caller still reads", async () => {
    const country = z.object({ id: z.number(), name: z.string() })
    const order = z.object({ id: z.number(), customerId: z.number(), countryId: z.number() })
    const countries = defineResource("share-countries", {
      one: "Country",
      other: "Countries",
      service: memoryService(country, { rows: [{ id: 34, name: "España" }] }),
      title: (row) => row.name,
      fields: {
        id: data(z.number()),
        name: textField(),
      },
    })
    const customers = defineResource("share-customers", {
      one: "Customer",
      other: "Customers",
      service: memoryService(country, { rows: [{ id: 7, name: "Ana" }] }),
      title: (row) => row.name,
      fields: {
        id: data(z.number()),
        name: textField(),
      },
    })
    const orderService = memoryService(order, { rows: [{ id: 1, customerId: 7, countryId: 34 }] })
    const release = gate()
    const slow: typeof orderService = {
      ...orderService,
      get: (id, context) =>
        Promise.race([release.opened.then(() => orderService.get(id, context)), aborted(context.signal)]),
    }
    const orders = defineResource("share-orders", {
      one: "Order",
      other: "Orders",
      service: slow,
      title: (row) => String(row.id),
      fields: {
        id: data(z.number()),
        customerId: relationField(() => customers, { required: true, show: "name", load: true }),
        countryId: relationField(() => countries, { required: true, show: "name", load: true }),
      },
    })
    const { wrapperFor } = layer()
    const wrapper = wrapperFor(() => signedIn("ana"))
    const hover = renderHook(() => useResource(orders, 1, { paths: ["customer"] }), { wrapper })
    const panel = renderHook(() => useResource(orders, 1, { paths: ["country"] }), { wrapper })
    await waitFor(() => expect(panel.result.current.isLoading).toBe(true))
    hover.unmount()
    release.open()
    await waitFor(() => expect(panel.result.current.row).toBeDefined())
    expect(panel.result.current.error).toBeUndefined()
  })
})

describe("writes", () => {
  test("a delete of several ids that fails part way still reloads the list", async () => {
    const service = memoryService(note, {
      rows: ["a", "b", "c"].map((id) => ({ id, owner: "ana", text: id })),
    })
    const remove = service.remove.bind(service)
    const notes = defineResource("partial-notes", {
      one: "Note",
      other: "Notes",
      service: {
        ...service,
        remove: async (target, context) => {
          if (target.kind !== TargetKind.ids) return remove(target, context)
          await remove({ kind: TargetKind.ids, ids: target.ids.slice(0, 1) }, context)
          throw new ServiceFailure(httpServiceError(403, {}))
        },
      },
      title: (row) => row.owner,
      fields: {
        id: data(z.string()),
        owner: textField(),
        text: textField(),
      },
    })
    const { wrapperFor } = layer({ errors: defineErrors({ retry: { attempts: 0 } }) })
    const { result } = renderHook(() => ({ list: useResourceList(notes), mutations: useResourceMutations(notes) }), {
      wrapper: wrapperFor(() => signedIn("ana")),
    })
    await waitFor(() => expect(result.current.list.rows).toHaveLength(3))
    await act(() => result.current.mutations.remove({ kind: TargetKind.ids, ids: ["a", "b"] }).catch(() => undefined))
    await waitFor(() => expect(result.current.list.rows.map((row) => row.id)).toEqual(["b", "c"]))
  })

  test("a failed optimistic update puts back its own row, not another update's", async () => {
    const service = memoryService(note, {
      rows: ["a", "b"].map((id) => ({ id, owner: "ana", text: id })),
    })
    const first = gate()
    const second = gate()
    const update = service.update.bind(service)
    let lists = 0
    const slow: typeof service = {
      ...service,
      list: async (query, context) => {
        lists += 1
        if (lists > 1) await second.opened
        return service.list(query, context)
      },
      update: async (id, patch, context) => {
        if (id === "a") {
          await first.opened
          throw new ServiceFailure(httpServiceError(500, {}))
        }
        await second.opened
        return update(id, patch, context)
      },
    }
    const notes = defineResource("optimistic-notes", {
      one: "Note",
      other: "Notes",
      service: slow,
      title: (row) => row.owner,
      fields: {
        id: data(z.string()),
        owner: textField(),
        text: textField(),
      },
    })
    const { wrapperFor } = layer({ errors: defineErrors({ retry: { attempts: 0 } }) })
    const { result } = renderHook(() => ({ list: useResourceList(notes), mutations: useResourceMutations(notes) }), {
      wrapper: wrapperFor(() => signedIn("ana")),
    })
    await waitFor(() => expect(result.current.list.rows).toHaveLength(2))
    const text = (id: string) => result.current.list.rows.find((row) => row.id === id)?.text
    let failing: Promise<unknown> = Promise.resolve()
    let saving: Promise<unknown> = Promise.resolve()
    act(() => {
      failing = result.current.mutations.update("a", { text: "A!" }, { optimistic: true }).catch(() => undefined)
    })
    await waitFor(() => expect(text("a")).toBe("A!"))
    act(() => {
      saving = result.current.mutations.update("b", { text: "B!" }, { optimistic: true })
    })
    await waitFor(() => expect(text("b")).toBe("B!"))
    first.open()
    await act(() => failing)
    await waitFor(() => expect(text("a")).toBe("a"))
    expect(text("b")).toBe("B!")
    second.open()
    await act(() => saving)
    await waitFor(() => expect(text("b")).toBe("B!"))
  })

  test("a failed optimistic update while a list loads for the first time lets it load", async () => {
    const service = memoryService(note, { rows: [{ id: "a", owner: "ana", text: "a" }] })
    let lists = 0
    const notes = defineResource("first-load-notes", {
      one: "Note",
      other: "Notes",
      service: {
        ...service,
        list: (query, context) => {
          lists += 1
          return lists === 1 ? aborted(context.signal) : service.list(query, context)
        },
        update: () => Promise.reject(new ServiceFailure(httpServiceError(500, {}))),
      },
      title: (row) => row.owner,
      fields: {
        id: data(z.string()),
        owner: textField(),
        text: textField(),
      },
    })
    const { wrapperFor } = layer({ errors: defineErrors({ retry: { attempts: 0 } }) })
    const { result } = renderHook(() => ({ list: useResourceList(notes), mutations: useResourceMutations(notes) }), {
      wrapper: wrapperFor(() => signedIn("ana")),
    })
    await waitFor(() => expect(lists).toBe(1))
    await act(() => result.current.mutations.update("a", { text: "A!" }, { optimistic: true }).catch(() => undefined))
    await waitFor(() => expect(result.current.list.rows).toHaveLength(1))
    expect(result.current.list.isLoading).toBe(false)
  })
})

describe("useResourceCount", () => {
  test("counts what a search shows, and polls with refresh.interval", async () => {
    const service = memoryService(note, {
      rows: ["Acme", "Acme Iberia", "Globex"].map((text, index) => ({ id: String(index), owner: "ana", text })),
    })
    const count = vi.spyOn(service, "count")
    const notes = defineResource("searched-notes", {
      one: "Note",
      other: "Notes",
      service,
      title: (row) => row.owner,
      fields: {
        id: data(z.string()),
        owner: textField(),
        text: textField(),
      },
    })
    const { wrapperFor } = layer()
    const { result } = renderHook(() => useResourceCount(notes, {}, { search: "acme", refresh: { interval: 20 } }), {
      wrapper: wrapperFor(() => signedIn("ana")),
    })
    await waitFor(() => expect(result.current.count).toBe(2))
    await waitFor(() => expect(count.mock.calls.length).toBeGreaterThan(2))
    expect(count.mock.calls.every(([, context]) => context.search === "acme")).toBe(true)
  })
})

describe("useReauthenticate", () => {
  test("an inline handler registers once, and the latest one runs", async () => {
    const errors = defineErrors({ retry: { delay: () => 0 } })
    const register = vi.spyOn(errors, "onReauthenticate")
    const { wrapperFor } = layer({ errors })
    const ran: number[] = []
    const { rerender } = renderHook(
      ({ round }: { round: number }) =>
        useReauthenticate(() => {
          ran.push(round)
          return true
        }),
      { wrapper: wrapperFor(() => signedIn("ana")), initialProps: { round: 1 } },
    )
    rerender({ round: 2 })
    rerender({ round: 3 })
    expect(register).toHaveBeenCalledTimes(1)
    let calls = 0
    const call = () => {
      calls += 1
      return calls === 1 ? Promise.reject(new ServiceFailure(httpServiceError(401, {}))) : Promise.resolve("ok")
    }
    expect(await errors.run(call, { operation: Operation.query })).toBe("ok")
    expect(ran).toEqual([3])
  })
})

describe("useResourceFeed polling", () => {
  test("each tick reads the first page alone, however many are loaded", async () => {
    const rows = Array.from({ length: 12 }, (_, index) => ({ id: String(index), owner: "ana", text: String(index) }))
    const pages: number[] = []
    const service: ResourceService<Note, string> = {
      capabilities: { position: PagePositionKind.page, total: TotalKind.exact },
      list: (query) => {
        const page = isPagePosition(query.position) ? query.position.page : 0
        pages.push(page)
        const items = rows.slice((page - 1) * query.size, page * query.size)
        return Promise.resolve({ items, total: rows.length })
      },
      get: unused,
      create: unused,
      update: unused,
      remove: unused,
    }
    const notes = defineResource("polled-feed", {
      one: "Note",
      other: "Notes",
      service,
      title: (row) => row.owner,
      fields: {
        id: data(z.string()),
        owner: textField(),
        text: textField(),
      },
    })
    const { wrapperFor } = layer()
    const { result } = renderHook(() => useResourceFeed(notes, { size: 4, refresh: { interval: 20 } }), {
      wrapper: wrapperFor(() => signedIn("ana")),
    })
    await waitFor(() => expect(result.current.rows).toHaveLength(4))
    act(() => result.current.loadMore())
    await waitFor(() => expect(result.current.rows).toHaveLength(8))
    act(() => result.current.loadMore())
    await waitFor(() => expect(result.current.rows).toHaveLength(12))
    const loaded = pages.length
    await waitFor(() => expect(pages.length - loaded).toBeGreaterThanOrEqual(3))
    expect(pages.slice(loaded).every((page) => page === 1)).toBe(true)
    expect(result.current.rows).toHaveLength(12)
  })
})
