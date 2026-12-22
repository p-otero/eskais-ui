// Spec: @vitest-environment node

import { describe, expect, test, vi } from "vitest"
import { z } from "zod"

import {
  data,
  defineAction,
  defineApp,
  defineController,
  defineLocale,
  defineResource,
  defineView,
  memoryRouter,
  memoryService,
  msg,
  numberField,
  textField,
  type Session,
} from "../../src/index.ts"
import { DraftPersist } from "../../src/entry/features.ts"
import { SettledTimeoutError } from "../../src/controller/settle.ts"
import { TargetKind } from "../../src/index.ts"
import { createResourceList } from "../../src/react/list-controller.ts"
import { denied } from "../decisions.ts"
import { createAppTest } from "../../src/testing/index.ts"

const item = z.object({ id: z.number(), name: z.string() })
type Item = z.infer<typeof item>

function itemsReadBy(name: (session: Session | undefined) => string) {
  const service = memoryService<Item, number>(item, {
    rows: [{ id: 1, name: "seed" }],
  })
  let reads = 0
  const resource = defineResource("review-items", {
    one: "Item",
    other: "Items",
    service: {
      ...service,
      list: (_query, call) => {
        reads += 1
        return Promise.resolve({
          items: [{ id: 1, name: name(call.session) }],
          total: 1,
        })
      },
    },
    title: (row) => row.name,
    fields: {
      id: data(z.number()),
      name: textField(),
    },
  })
  return { resource, reads: () => reads }
}

describe("createAppTest reset", () => {
  test("reads the data onReset reseeded, and reads again on the next invalidation", async () => {
    let value = "before"
    const { resource, reads } = itemsReadBy(() => value)
    const app = createAppTest(defineApp(), {
      onReset: () => {
        value = "after"
      },
    })
    try {
      const list = app.list(resource)
      await app.settled()
      expect(list.getState().rows.map((row) => row.name)).toEqual(["before"])

      await app.reset()
      expect(list.getState().rows.map((row) => row.name)).toEqual(["after"])
      expect(app.client.getQueryCache().getAll().length).toBeGreaterThan(0)
      const afterReset = reads()

      value = "invalidated"
      await app.client.invalidateQueries()
      await app.settled()
      expect(reads()).toBe(afterReset + 1)
      expect(list.getState().rows.map((row) => row.name)).toEqual(["invalidated"])
    } finally {
      app.dispose()
    }
  })
})

describe("createAppTest with", () => {
  test("gives each session its own cache, so the same user with other permissions reads again", async () => {
    const admin = { id: 5, role: "admin" }
    const viewer = { id: 5, role: "viewer" }
    const { resource, reads } = itemsReadBy((session) => (session?.user === admin ? "admin" : "viewer"))
    const app = createAppTest(defineApp(), { as: admin })
    try {
      const asAdmin = app.list(resource)
      const asViewer = app.as(viewer).list(resource)
      await app.settled()
      expect(asAdmin.getState().rows.map((row) => row.name)).toEqual(["admin"])
      expect(asViewer.getState().rows.map((row) => row.name)).toEqual(["viewer"])
      expect(reads()).toBe(2)
    } finally {
      app.dispose()
    }
  })

  test("shares the cache only when asked", async () => {
    const admin = { id: 5, role: "admin" }
    const viewer = { id: 5, role: "viewer" }
    const { resource, reads } = itemsReadBy((session) => (session?.user === admin ? "admin" : "viewer"))
    const app = createAppTest(defineApp(), { as: admin })
    try {
      const shared = app.as(viewer, { shareCache: true })
      expect(shared.client).toBe(app.client)
      expect(app.as(viewer).client).not.toBe(app.client)
      shared.list(resource)
      app.list(resource)
      await app.settled()
      expect(reads()).toBe(1)
    } finally {
      app.dispose()
    }
  })

  test("reset, settled, dispose and leaks reach every actor's cache", async () => {
    const { resource } = itemsReadBy(() => "row")
    const app = createAppTest(defineApp())
    const actor = app.as({ id: 6, role: "viewer" })
    const list = actor.list(resource)
    await app.settled()
    expect(list.getState().rows).toHaveLength(1)
    await app.reset()
    expect(list.getState().rows).toHaveLength(1)
    app.dispose()
    app.assertNoLeaks()
    expect(actor.client.getQueryCache().getAll()).toHaveLength(0)
  })
})

describe("createAppTest settled", () => {
  test("waits for work one controller starts in another", async () => {
    const app = createAppTest(defineApp())
    const gate = Promise.withResolvers<void>()
    let done = false
    const second = app.use(
      defineController((ctx) => ({
        read: () => 0,
        actions: {
          go: () =>
            ctx.track(
              gate.promise.then(() => {
                done = true
              }),
            ),
        },
      })),
    )
    const first = app.use(
      defineController((ctx) => ({
        read: () => 0,
        actions: {
          go: () =>
            ctx.track(
              Promise.resolve().then(() => {
                void second.actions.go()
              }),
            ),
        },
      })),
    )
    try {
      void first.actions.go()
      const settling = app.settled()
      let finished = false
      void settling.then(() => {
        finished = true
      })
      await new Promise((resolve) => setTimeout(resolve, 20))
      expect(finished).toBe(false)
      gate.resolve()
      await settling
      expect(done).toBe(true)
    } finally {
      app.dispose()
    }
  })

  test("names what is still pending when it times out", async () => {
    const app = createAppTest(defineApp())
    const never = new Promise<void>(() => {})
    let uploading = false
    const stuck = app.use(
      defineController(
        (ctx) => {
          ctx.isBusy(
            () => uploading,
            () => "upload",
          )
          return {
            read: () => 0,
            actions: {
              go: () => {
                uploading = true
                return ctx.track(never)
              },
            },
          }
        },
        {
          name: "uploader",
        },
      ),
    )
    try {
      void stuck.actions.go()
      expect(app.pending()).toEqual([
        { controller: "uploader", resource: undefined, work: "tracked work" },
        { controller: "uploader", resource: undefined, work: "upload" },
      ])
      const failure = await app.settled({ timeoutMs: 30 }).catch((error: unknown) => error)
      expect(failure).toBeInstanceOf(SettledTimeoutError)
      expect(String(failure)).toMatch(/uploader.*upload/u)
    } finally {
      app.dispose()
    }
  })

  test("names the list and its request", async () => {
    const { resource } = itemsReadBy(() => "row")
    const app = createAppTest(defineApp())
    try {
      app.list(resource)
      const pending = app.pending()
      expect(pending).toHaveLength(1)
      expect(pending[0]).toMatchObject({ controller: "list", resource: "review-items" })
      expect(pending[0]?.work).toContain("review-items")
      await app.settled()
      expect(app.pending()).toEqual([])
    } finally {
      app.dispose()
    }
  })
})

describe("createAppTest use", () => {
  test("a controller disposed on its own leaves the scope", () => {
    const app = createAppTest(defineApp())
    const first = app.use(defineController(() => ({ read: () => 0 })))
    const second = app.use(defineController(() => ({ read: () => 1 })))
    expect(app.scope.size()).toBe(2)
    first.dispose()
    second.dispose()
    expect(app.scope.size()).toBe(0)
    app.assertNoLeaks()
    app.dispose()
  })

  test("a leaked observer is reported even after dispose cleared the cache", async () => {
    const { resource } = itemsReadBy(() => "row")
    const app = createAppTest(defineApp())
    const outside = createResourceList(resource, { client: app.client })
    await outside.settled()
    app.dispose()
    expect(() => {
      app.assertNoLeaks()
    }).toThrow(/QueryObserver/u)
    outside.dispose()
  })
})

describe("createAppTest with a routed view", () => {
  test("reset ends, and puts the view back to its own initial state", async () => {
    const { resource } = itemsReadBy(() => "row")
    const app = createAppTest(defineApp())
    const router = memoryRouter("/?page=2")
    const view = defineView(resource, { size: 5 })
    const detach = view.attach({ router })
    try {
      const list = app.list(resource, { view })
      await app.settled()
      expect(list.getState().state.page).toBe(2)
      await app.reset()
      expect(list.getState().state).toMatchObject({ page: 1, size: 5 })
      expect(router.location().search).toBe("")
    } finally {
      detach()
      app.dispose()
    }
  })
})

describe("createAppTest polling", () => {
  test("a refresh interval polls in Node, on fake timers", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    let value = "first"
    const { resource, reads } = itemsReadBy(() => value)
    const app = createAppTest(defineApp())
    try {
      const list = app.list(resource, { refresh: { interval: 1000 } })
      await app.settled()
      expect(list.getState().rows.map((row) => row.name)).toEqual(["first"])
      value = "polled"
      await vi.advanceTimersByTimeAsync(1000)
      await app.settled()
      expect(reads()).toBeGreaterThan(1)
      expect(list.getState().rows.map((row) => row.name)).toEqual(["polled"])
    } finally {
      app.dispose()
      vi.useRealTimers()
    }
  })
})

describe("createAppTest locale", () => {
  test("an action's own message reason reads in the test's language, with the can that gave it", () => {
    const locale = defineLocale("en", { messages: { orders: { needsManager: "Orders over €1,000 need a manager." } } })
    const order = z.object({ id: z.number(), total: z.number() })
    type Order = z.infer<typeof order>
    const orders = defineResource("review-orders", {
      one: "Order",
      other: "Orders",
      service: memoryService<Order, number>(order, { rows: [] }),
      title: (row) => String(row.id),
      fields: {
        id: data(z.number()),
        total: numberField({ required: true }),
      },
    })
    const approve = defineAction(orders, {
      id: "orders.approve",
      can: ({ row }) => (row?.total ?? 0) <= 1_000 || { allowed: false, reason: msg("orders.needsManager") },
      run: (row) => Promise.resolve(row),
    })
    const app = createAppTest(defineApp(), { as: { id: 2 }, locale })
    try {
      const allowed = app.action(approve, { on: { id: 7, total: 4_000 } }).getState().decision
      expect(allowed).toEqual(denied("Orders over €1,000 need a manager.", { rule: "orders.approve:can" }))
    } finally {
      app.dispose()
    }
  })
})

describe("createAppTest mutations and drafts", () => {
  test("mutations write through the service, and settled waits for them", async () => {
    const service = memoryService<Item, number>(item, { rows: [{ id: 1, name: "old" }] })
    const answer = Promise.withResolvers<void>()
    const slow: typeof service = {
      ...service,
      update: async (id, patch, call) => {
        await answer.promise
        return service.update(id, patch, call)
      },
    }
    const resource = defineResource("mutated-items", {
      one: "Item",
      other: "Items",
      service: slow,
      title: (row) => row.name,
      fields: {
        id: data(z.number()),
        name: textField(),
      },
    })
    const app = createAppTest(defineApp())
    try {
      const list = app.list(resource)
      const writes = app.mutations(resource)
      await app.settled()
      void writes.actions.update(1, { name: "new" }, { optimistic: true })
      await vi.waitFor(() => {
        expect(list.getState().rows.map((row) => row.name)).toEqual(["new"])
      })
      expect(writes.getState().pending).toBe(1)
      expect(app.pending()).toContainEqual({ controller: "mutations", resource: "mutated-items", work: "tracked work" })
      answer.resolve()
      await app.settled()
      expect(writes.getState()).toEqual({ pending: 0, error: undefined })
      expect(service.rows().map((row) => row.name)).toEqual(["new"])
      await writes.actions.remove({ kind: TargetKind.ids, ids: [1] })
      await app.settled()
      expect(list.getState().rows).toEqual([])
    } finally {
      app.dispose()
    }
  })

  test("a draft stored locally is offered again to the next draft of that key", async () => {
    const app = createAppTest(defineApp())
    try {
      const first = app.draft<{ title: string }>({ key: "ticket-new", persist: DraftPersist.local })
      await first.actions.save({ title: "Printer jam" })
      const reload = app.draft<{ title: string }>({ key: "ticket-new", persist: DraftPersist.local })
      await app.settled()
      expect(reload.getState().stored).toBeDefined()
      expect(reload.actions.restore().values).toEqual({ title: "Printer jam" })
    } finally {
      app.dispose()
    }
  })
})
