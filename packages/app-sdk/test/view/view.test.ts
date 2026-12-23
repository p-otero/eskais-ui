import { describe, expect, test } from "vitest"

import {
  TargetKind,
  hashRouter,
  defineView,
  ListHistory,
  localViews,
  memoryRouter,
  SortDirection,
} from "../../src/index.ts"
import { defineQueryCodec, SortSyntax } from "../../src/entry/auth.ts"
import { ActionRefusedError } from "../../src/index.ts"
import { memoryPreferences } from "../../src/entry/settings.ts"
import { SelectionKind } from "../../src/core/constants.ts"
import { backoffice, CustomerStatus, signal } from "../fixtures.ts"
import { allowed, denied } from "../decisions.ts"

const context = () => ({ signal: signal() })

describe("defineView", () => {
  test("a new filter, search, sort or size goes back to page 1", () => {
    const view = defineView(backoffice().customers)
    view.setPage(3)
    expect(view.getState().page).toBe(3)
    view.setFilter("status", CustomerStatus.blocked)
    expect(view.getState()).toMatchObject({ page: 1, filter: { status: CustomerStatus.blocked } })
    view.setPage(2)
    view.setSearch("acme")
    expect(view.getState().page).toBe(1)
    expect(view.query()).toMatchObject({
      search: "acme",
      filter: { status: CustomerStatus.blocked },
      position: { page: 1 },
    })
  })

  test("follows and writes the URL through the router, keeping other params", () => {
    const router = memoryRouter("/customers?tab=x&status=blocked&page=2&sort=email.desc")
    const view = defineView(backoffice().customers)
    const detach = view.attach({ router })
    expect(view.getState()).toMatchObject({
      filter: { status: CustomerStatus.blocked },
      page: 2,
      sort: [{ field: "email", direction: SortDirection.desc }],
    })
    view.setSearch("ana")
    expect(router.location()).toEqual({
      pathname: "/customers",
      search: "?tab=x&q=ana&sort=email.desc&status=blocked",
      hash: "",
    })
    router.navigate("/customers?status=active")
    expect(view.getState()).toMatchObject({ filter: { status: CustomerStatus.active }, search: "", page: 1 })
    detach()
    view.setPage(4)
    expect(router.location().search).toBe("?status=active")
  })

  test("url builds the address of a filtered, sorted page that opens on the same state", () => {
    const view = defineView(backoffice().customers, { size: 50 })
    view.setSearch("current state stays out")
    const state = {
      filter: { status: CustomerStatus.blocked },
      sort: [{ field: "email", direction: SortDirection.desc }],
      page: 3,
    }
    const url = view.url(state)
    expect(url).toBe("/customers?sort=email.desc&page=3&status=blocked")
    expect(view.url()).toBe("/customers")
    const opened = defineView(backoffice().customers, { size: 50, search: url.slice(url.indexOf("?")) })
    expect(opened.getState()).toMatchObject({ ...state, search: "", size: 50 })
  })

  test("url uses the view's codec and prefix, keeps other params and goes through the router's href", () => {
    const codec = defineQueryCodec({ sort: { syntax: SortSyntax.signed } })
    const view = defineView(backoffice().customers, { codec, urlPrefix: "c." })
    const sort = [{ field: "email", direction: SortDirection.desc }]
    const url = view.url({ sort, search: "ana" }, { path: "/admin/customers", search: "?tab=x&c.page=9" })
    expect(url).toBe("/admin/customers?tab=x&c.q=ana&c.sort=-email")
    const router = memoryRouter(url)
    const opened = defineView(backoffice().customers, { codec, urlPrefix: "c." })
    opened.attach({ router })
    expect(opened.getState()).toMatchObject({ sort, search: "ana", page: 1 })
    const hash = hashRouter()
    expect(view.url({ page: 2 }, { router: hash })).toBe("#/customers?c.page=2")
  })

  test("url refuses an unknown filter or scope and a page below 1, with the tag", () => {
    const view = defineView(backoffice().customers)
    // @ts-expect-error -- the customers have no such filter
    const unknownFilter = () => view.url({ filter: { colour: "red" } })
    expect(unknownFilter).toThrow(ActionRefusedError)
    expect(unknownFilter).toThrow('url isn\'t available: no filter named "colour". [unavailable:url]')
    expect(() => view.url({ scope: "vip" })).toThrow('no scope named "vip"')
    expect(() => view.url({ page: 0 })).toThrow("pages start at 1")
  })

  test("a view has something to save once its filter, search, sort or columns move, not its page", () => {
    const { customers } = backoffice()
    const view = defineView(customers, {
      presets: [{ id: "es", label: "España", state: { filter: { countryId: 34 } } }],
    })
    expect(view.views.unsaved()).toBe(false)
    view.setPage(2)
    expect(view.views.unsaved()).toBe(false)
    view.setSearch("ana")
    expect(view.views.unsaved()).toBe(true)
    view.setSearch("")
    expect(view.views.unsaved()).toBe(false)
    view.views.apply("es")
    expect(view.views.unsaved()).toBe(false)
    view.setFilter("status", CustomerStatus.blocked)
    expect(view.views.unsaved()).toBe(true)
  })

  test("two views on one page keep their params apart with a prefix", () => {
    const router = memoryRouter("/")
    const first = defineView(backoffice().customers, { urlPrefix: "a." })
    const second = defineView(backoffice().customers, { urlPrefix: "b." })
    first.attach({ router })
    second.attach({ router })
    first.setPage(2)
    second.setSearch("x")
    expect(router.location().search).toBe("?a.page=2&b.q=x")
  })

  test("selects ids, then everything that matches, and a new filter clears a query selection", () => {
    const view = defineView(backoffice().customers)
    view.selection.select(["1", "2"])
    view.selection.toggle("2")
    expect(view.selection.get()).toEqual({ kind: SelectionKind.ids, ids: ["1"] })
    expect(view.selection.target()).toEqual({ kind: TargetKind.ids, ids: ["1"] })
    view.setFilter("status", CustomerStatus.blocked)
    view.selection.selectAllMatching()
    view.selection.toggle("9", false)
    expect(view.selection.count(30)).toBe(29)
    expect(view.selection.has("9")).toBe(false)
    expect(view.selection.on([])).toEqual({
      kind: TargetKind.query,
      filter: { status: CustomerStatus.blocked },
      except: ["9"],
    })
    view.setFilter("status", CustomerStatus.active)
    expect(view.selection.get()).toEqual({ kind: SelectionKind.ids, ids: [] })
  })

  test("scopes and a base filter join the person's filter", () => {
    const view = defineView(backoffice().customers, {
      scopes: [
        { id: "active", label: "Activos", filter: { status: CustomerStatus.active } },
        { id: "blocked", label: "Bloqueados", filter: { status: CustomerStatus.blocked } },
      ],
      baseFilter: { countryId: 34 },
    })
    expect(view.filter()).toEqual({ countryId: 34, status: CustomerStatus.active })
    view.setScope("blocked")
    expect(view.filter()).toEqual({ countryId: 34, status: CustomerStatus.blocked })
  })

  test("saves views in this browser, applies them and presets, and refuses an unknown one", async () => {
    const store = localViews(memoryPreferences())
    const view = defineView(backoffice().customers, {
      store,
      presets: [{ id: "es", label: "España", state: { filter: { countryId: 34 } } }],
    })
    expect(view.local).toBe(false)
    view.setFilter("status", CustomerStatus.blocked)
    view.setSort([{ field: "createdAt", direction: SortDirection.desc }])
    view.setColumns(["name", "email", "createdAt"])
    const saved = await view.views.save("Bloqueados ES", context())
    expect(saved).toMatchObject({
      label: "Bloqueados ES",
      local: true,
      state: { filter: { status: CustomerStatus.blocked } },
    })
    view.clearFilters()
    expect(view.views.apply(saved.id)).toEqual(allowed)
    expect(view.getState()).toMatchObject({
      filter: { status: CustomerStatus.blocked },
      columns: ["name", "email", "createdAt"],
      view: saved.id,
    })
    expect(view.views.apply("es")).toEqual(allowed)
    expect(view.getState().filter).toEqual({ countryId: 34 })
    expect(view.views.apply("nope")).toEqual(denied('no view named "nope"'))
    const again = defineView(backoffice().customers, { store })
    expect(await again.views.load(context())).toHaveLength(1)
    await again.views.remove(saved.id, context())
    expect(await store.list("customers", context())).toEqual([])
  })

  test("tells a modified view, saves it back, renames it and applies the default on load", async () => {
    const store = localViews(memoryPreferences())
    const view = defineView(backoffice().customers, {
      store,
      presets: [{ id: "es", label: "España", state: { filter: { countryId: 34 } } }],
    })
    view.setFilter("status", CustomerStatus.blocked)
    const saved = await view.views.save("Bloqueados", context())
    expect(view.views.current()).toBe(saved.id)
    expect(view.views.modified()).toBe(false)
    view.setSearch("ana")
    expect(view.views.current()).toBe(saved.id)
    expect(view.views.modified()).toBe(true)
    await view.views.update(saved.id, context())
    expect(view.views.modified()).toBe(false)
    expect(view.views.list()[0]?.state.search).toBe("ana")
    view.setColumns(["name"])
    expect(view.views.modified()).toBe(true)
    view.setColumns(undefined)
    expect(view.views.modified()).toBe(false)
    expect((await view.views.rename(saved.id, "Bloqueadas", context())).label).toBe("Bloqueadas")
    expect(view.views.checkSaved("es")).toEqual(denied('"es" is one of the app\'s own views'))
    expect(view.views.checkSaved("x")).toEqual(denied('no view named "x"'))
    const other = await view.views.save("Otra", context())
    await view.views.setDefault(saved.id, context())
    expect(view.views.defaultView()?.id).toBe(saved.id)
    await view.views.setDefault(other.id, context())
    expect((await store.list("customers", context())).map((entry) => entry.isDefault === true)).toEqual([false, true])
    const fresh = defineView(backoffice().customers, { store })
    await fresh.views.load(context())
    expect(fresh.getState()).toMatchObject({ view: other.id, filter: { status: CustomerStatus.blocked } })
    const filtered = defineView(backoffice().customers, { store })
    filtered.setFilter("status", CustomerStatus.active)
    await filtered.views.load(context())
    expect(filtered.getState().view).toBeUndefined()
    view.views.apply("es")
    view.setFilter("countryId", 33)
    expect(view.views.modified()).toBe(true)
  })

  test("refuses an unknown filter and a page out of range, with why", () => {
    const view = defineView(backoffice().customers)
    expect(view.checkFilter("status")).toEqual(allowed)
    expect(view.checkFilter("x")).toEqual(denied('no filter named "x"'))
    expect(view.checkPage(5, 4)).toEqual(denied("there are 4 pages"))
    expect(view.checkPage(2, 4)).toEqual(allowed)
  })

  test("setFilter, setPage and setScope run their own check and return the refusal, keeping the state", () => {
    const view = defineView(backoffice().customers, {
      scopes: [{ id: "active", label: "Activos", filter: { status: CustomerStatus.active } }],
    })
    expect(view.setPage(2)).toEqual(allowed)
    expect(view.setPage(0)).toEqual(denied("pages start at 1"))
    expect(view.setFilter("x", 1)).toEqual(denied('no filter named "x"'))
    expect(view.setScope("gone")).toEqual(denied('no scope named "gone"'))
    expect(view.checkScope(undefined)).toEqual(allowed)
    expect(view.getState()).toMatchObject({ page: 2, filter: {}, scope: "active" })
    expect(view.setFilter("status", CustomerStatus.blocked)).toEqual(allowed)
    expect(view.setScope(undefined)).toEqual(allowed)
    expect(view.getState()).toMatchObject({ page: 1, filter: { status: CustomerStatus.blocked }, scope: undefined })
  })

  test("remembers the visible columns in its preferences", async () => {
    const preferences = memoryPreferences({ "columns:customers": ["email"] })
    const view = defineView(backoffice().customers, { preferences, url: false })
    view.attach({ router: memoryRouter() })
    await Promise.resolve()
    await Promise.resolve()
    expect(view.getState().columns).toEqual(["email"])
    view.setColumns(["name"])
    expect(preferences.get("columns:customers")).toEqual(["name"])
  })
})

test("attach without a router keeps the URL as it is", () => {
  const router = memoryRouter("/customers?status=blocked")
  const view = defineView(backoffice().customers)
  const detach = view.attach({ router })
  expect(view.getState().filter).toEqual({ status: CustomerStatus.blocked })
  detach()
  const other = defineView(backoffice().customers)
  other.attach()()
  expect(other.getState().filter).toEqual({})
})

describe("saved views' run options", () => {
  test("take an optional bag, save takes shared and isDefault in it, and an unknown id is the tagged refusal", async () => {
    const store = localViews(memoryPreferences())
    const view = defineView(backoffice().customers, { store })
    const saved = await view.views.save("Mine", { isDefault: true })
    expect(saved).toMatchObject({ label: "Mine", isDefault: true })
    const other = await view.views.save("Shared", { shared: true })
    expect(other).toMatchObject({ label: "Shared", shared: true })
    expect(await view.views.load()).toHaveLength(2)
    await view.views.rename(saved.id, "Renamed")
    await view.views.setDefault(other.id)
    expect(view.views.defaultView()?.id).toBe(other.id)
    for (const call of [
      () => view.views.update("nope"),
      () => view.views.rename("nope", "x"),
      () => view.views.setDefault("nope"),
    ]) {
      // oxlint-disable-next-line no-await-in-loop -- each call is checked on its own
      await expect(call()).rejects.toBeInstanceOf(ActionRefusedError)
    }
    await expect(view.views.update("nope")).rejects.toThrow('no view named "nope". [unavailable:update]')
    await view.views.remove(saved.id)
    expect(view.views.list().map((entry) => entry.id)).toEqual([other.id])
  })
})

const attached = (options: { history?: ListHistory } = {}, path = "/customers") => {
  const inner = memoryRouter(path)
  const writes: boolean[] = []
  const router = {
    ...inner,
    navigate: (to: string, given?: { replace?: boolean }) => {
      writes.push(given?.replace !== true)
      inner.navigate(to, given)
    },
  }
  const view = defineView(backoffice().customers, options)
  view.attach({ router })
  return { view, writes }
}

describe("the browser's history", () => {
  test("a page, a filter and a sort are steps Back undoes; typing in the search and choosing columns aren't", () => {
    const { view, writes } = attached()
    view.setPage(2)
    view.setFilter("status", CustomerStatus.blocked)
    view.setState({ sort: [{ field: "email", direction: SortDirection.desc }] })
    expect(writes).toEqual([true, true, true])
    view.setSearch("a")
    view.setSearch("ac")
    expect(writes.slice(3).every((pushed) => !pushed)).toBe(true)
  })

  test("reading the address adds no step, or Back would land where the view moves on again", () => {
    const { writes } = attached({}, "/customers?status=blocked&page=2")
    expect(writes.filter(Boolean)).toEqual([])
  })

  test("`ListHistory.replace` keeps one entry for the list", () => {
    const { view, writes } = attached({ history: ListHistory.replace })
    view.setPage(2)
    view.setFilter("status", CustomerStatus.blocked)
    expect(writes).toEqual([false, false])
  })
})
