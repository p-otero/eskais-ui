import { afterEach, describe, expect, test, vi } from "vitest"

import {
  defineDraft,
  DraftPersist,
  exportCsv,
  hashRouter,
  historyRouter,
  isStoredDraft,
  memoryPreferences,
  memoryRouter,
  RouterKind,
  tanstackRouter,
  toCsv,
  type TanstackRouterLike,
} from "../src/index.ts"
import { backoffice, signal } from "./fixtures.ts"

afterEach(() => {
  window.history.replaceState(null, "", "/")
})

describe("routers", () => {
  test("hashRouter reads and writes the fragment and notifies on hashchange", () => {
    const router = hashRouter()
    const seen: string[] = []
    const stop = router.subscribe(() => seen.push(router.location().pathname))
    router.navigate("/customers/7?tab=orders")
    expect(window.location.hash).toBe("#/customers/7?tab=orders")
    expect(router.location()).toEqual({ pathname: "/customers/7", search: "?tab=orders", hash: "" })
    expect(router.location()).toBe(router.location())
    expect(router.href("/orders")).toBe("#/orders")
    expect(seen).toEqual(["/customers/7"])
    stop()
    expect(router.kind).toBe(RouterKind.hash)
  })

  test("historyRouter pushes paths under its base", () => {
    const router = historyRouter({ base: "/admin" })
    router.navigate("/customers?page=2")
    expect(window.location.pathname).toBe("/admin/customers")
    expect(router.location()).toMatchObject({ pathname: "/customers", search: "?page=2" })
    expect(router.href("/x")).toBe("/admin/x")
  })

  test("a blocked memory router asks before leaving", async () => {
    const router = memoryRouter("/a")
    const ask = vi.fn(() => Promise.resolve(false))
    const dirty = true
    const unblock = router.block?.(() => dirty, ask)
    router.navigate("/b")
    await vi.waitFor(() => expect(ask).toHaveBeenCalled())
    expect(router.location().pathname).toBe("/a")
    unblock?.()
    router.navigate("/b")
    expect(router.location().pathname).toBe("/b")
  })

  test("tanstackRouter goes through the router's history, given lazily", () => {
    let path = "/customers"
    const listeners = new Set<() => void>()
    const fake: TanstackRouterLike = {
      history: {
        get location() {
          return { pathname: path, search: "", hash: "" }
        },
        subscribe: (listener) => {
          listeners.add(listener)
          return () => listeners.delete(listener)
        },
        push(next) {
          path = next
          for (const listener of listeners) listener()
        },
        replace(next) {
          path = next
        },
        createHref: (to) => `/app${to}`,
      },
    }
    const router = tanstackRouter(() => fake)
    const seen = vi.fn()
    router.subscribe(seen)
    router.navigate("/orders")
    expect(router.location().pathname).toBe("/orders")
    expect(seen).toHaveBeenCalledTimes(1)
    expect(router.href("/x")).toBe("/app/x")
  })
})

describe("defineDraft", () => {
  test("stores a draft, offers it back, and refuses restore without one", async () => {
    const store = memoryPreferences()
    const draft = defineDraft<{ name: string }>({ key: "customers:new", persist: store })
    expect(draft.restore()).toEqual({ allowed: false, reason: "there is no draft" })
    draft.save({ name: "Acme" })
    const loaded = await draft.load()
    expect(loaded?.values).toEqual({ name: "Acme" })
    expect(draft.getSnapshot().stored?.savedAt).toBeInstanceOf(Date)
    const restored = draft.restore()
    expect(isStoredDraft(restored) ? restored.values : undefined).toEqual({ name: "Acme" })
    draft.save({ name: "B" })
    draft.discard()
    expect(await draft.load()).toBeUndefined()
  })

  test("keeps memory drafts across instances of the same key, and guards the router while dirty", async () => {
    defineDraft<{ a: number }>({ key: "same", persist: DraftPersist.memory }).save({ a: 1 })
    expect((await defineDraft<{ a: number }>({ key: "same" }).load())?.values).toEqual({ a: 1 })
    const router = memoryRouter("/form")
    const ask = vi.fn(() => Promise.resolve(true))
    const draft = defineDraft<object>({ key: "guarded", ask })
    const release = draft.guard(router)
    draft.setDirty(true)
    router.navigate("/away")
    await vi.waitFor(() => expect(router.location().pathname).toBe("/away"))
    expect(ask).toHaveBeenCalledTimes(1)
    release()
  })
})

describe("CSV export", () => {
  test("escapes quotes, separators and formula starts", () => {
    const csv = toCsv(
      [{ name: 'Acme "Labs", S.L.', note: "=SUM(A1)", tags: ["a", "b"] }],
      [
        { key: "name", label: "Nombre" },
        { key: "note", label: "Nota" },
        { key: "tags", label: "Tags" },
      ],
    )
    expect(csv).toBe('Nombre,Nota,Tags\r\n"Acme ""Labs"", S.L.",\'=SUM(A1),"a, b"')
  })

  test("reads every page of the query, and refuses over the limit", async () => {
    const { customers } = backoffice({ count: 40 })
    const csv = await exportCsv(
      customers,
      { filter: {}, sort: [] },
      { columns: [{ key: "email", label: "Email" }], context: { signal: signal() }, pageSize: 15 },
      () => "too many",
    )
    expect(csv).toEqual(expect.any(String))
    expect(String(csv).split("\r\n")).toHaveLength(41)
    const small = { ...customers, exportLimit: 10 }
    const refused = await exportCsv(
      small,
      { filter: {}, sort: [] },
      { columns: [{ key: "email", label: "Email" }], context: { signal: signal() } },
      (total, limit) => `${String(total)} rows exceed the ${String(limit)}-row limit`,
    )
    expect(refused).toEqual({ allowed: false, reason: "40 rows exceed the 10-row limit" })
  })
})
