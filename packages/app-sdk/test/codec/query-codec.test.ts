import { describe, expect, test } from "vitest"

import {
  defineQueryCodec,
  flagParam,
  listParam,
  QueryPreset,
  SortDirection,
  SortSyntax,
  tokenParam,
  type QueryState,
} from "../../src/index.ts"

const { asc, desc } = SortDirection

type TicketFilter = { status?: string; priority?: string; assignee?: string }

const ticketsUrl = defineQueryCodec<TicketFilter>({
  sort: { syntax: SortSyntax.signed, aliases: { sla: "slaDueAt" } },
})
const ticketsBackend = defineQueryCodec<TicketFilter>({
  preset: QueryPreset.rest,
  params: { assignee: { name: "assigneeId" } },
})

type ProductFilter = { lowStock?: boolean; category?: string }

const productsUrl = defineQueryCodec<ProductFilter>({
  sort: { syntax: SortSyntax.signed },
  params: { lowStock: flagParam() },
})
const productsBackend = defineQueryCodec<ProductFilter>({
  preset: QueryPreset.spring,
  sort: { aliases: { unitPrice: "price", stockOnHand: "onHand" } },
})

const defaults = { search: "", sort: [], page: 1, size: 20, filter: {} }

function urlOf(params: URLSearchParams) {
  return decodeURIComponent(params.toString())
}

describe("defineQueryCodec", () => {
  test("the app preset writes what defineView always wrote", () => {
    const codec = defineQueryCodec()
    const state = {
      filter: { status: ["open", "closed"], vip: true },
      search: "acme",
      sort: [
        { field: "name", direction: asc },
        { field: "total", direction: desc },
      ],
      page: 2,
      size: 50,
    }
    const params = codec.encode(state, { defaults: { ...defaults, size: 25 } })
    expect(urlOf(params)).toBe("q=acme&sort=name.asc,total.desc&page=2&size=50&status=open&status=closed&vip=true")
    expect(codec.decode(params, { keys: ["status", "vip"] })).toEqual({
      ...state,
      filter: { status: ["open", "closed"], vip: "true" },
    })
  })

  test("support tickets: `-sla` in the URL, `slaDueAt,desc` and `assigneeId` on the backend", () => {
    const url = new URLSearchParams("q=printer&status=open&assignee=me&sort=-sla&page=2")
    const state = ticketsUrl.decode(url, { keys: ["status", "priority", "assignee"], defaults })
    expect(state).toEqual({
      filter: { status: "open", assignee: "me" },
      search: "printer",
      sort: [{ field: "slaDueAt", direction: desc }],
      page: 2,
      size: 20,
    })
    expect(urlOf(ticketsUrl.encode(state, { defaults }))).toBe("q=printer&sort=-sla&page=2&status=open&assignee=me")
    const backend = ticketsBackend.encode(state)
    expect(urlOf(backend)).toBe("q=printer&sort=slaDueAt,desc&page=2&size=20&status=open&assigneeId=me")
    expect(ticketsBackend.decode(backend, { keys: ["status", "assignee"] })).toEqual(state)
  })

  test("signed sorts read `+field`, several fields and repeated params", () => {
    expect(ticketsUrl.decodeSort(["priority,-sla"])).toEqual([
      { field: "priority", direction: asc },
      { field: "slaDueAt", direction: desc },
    ])
    expect(ticketsUrl.decodeSort(["+priority", "-sla"])).toEqual([
      { field: "priority", direction: asc },
      { field: "slaDueAt", direction: desc },
    ])
    const repeated = defineQueryCodec({ sort: { syntax: SortSyntax.signed, repeat: true } })
    expect(
      repeated.encodeSort([
        { field: "a", direction: desc },
        { field: "b", direction: asc },
      ]),
    ).toEqual(["-a", "b"])
    expect(ticketsUrl.decodeSort([])).toBeUndefined()
  })

  test("inventory products: `lowStock=1`, a 1-based page and `-price` over Spring's 0-based `unitPrice,desc`", () => {
    const url = new URLSearchParams("q=widget&lowStock=1&sort=-price&page=3")
    const state = productsUrl.decode(url, { keys: ["lowStock", "category"], defaults })
    expect(state).toEqual({
      filter: { lowStock: true },
      search: "widget",
      sort: [{ field: "price", direction: desc }],
      page: 3,
      size: 20,
    })
    expect(urlOf(productsUrl.encode(state, { defaults }))).toBe("q=widget&sort=-price&page=3&lowStock=1")
    const backend = productsBackend.encode(state)
    expect(urlOf(backend)).toBe("q=widget&sort=unitPrice,desc&page=2&size=20&lowStock=true")
    expect(
      productsBackend.decode(backend, { keys: ["lowStock"], decode: (_key, [value]) => value === "true" }),
    ).toEqual(state)
  })

  test("Spring's sort reads a field alone as ascending and either case", () => {
    expect(productsBackend.decodeSort(["name", "stockOnHand,DESC", ",asc"])).toEqual([
      { field: "name", direction: asc },
      { field: "onHand", direction: desc },
    ])
  })

  test("a 0-based query never reads a page before the first", () => {
    expect(productsBackend.decodePage("0")).toBe(1)
    expect(productsBackend.decodePage("-1")).toBeUndefined()
    expect(productsBackend.decodePage("two")).toBeUndefined()
    expect(productsBackend.encodePage(1)).toBe("0")
  })

  test("purchase orders: the default sort stays out of the URL and always goes to the backend", () => {
    const sort = [{ field: "number", direction: desc }]
    const state: QueryState<{ status?: string }> = { filter: { status: "draft" }, search: "", sort, page: 1, size: 20 }
    const url = defineQueryCodec<{ status?: string }>({ sort: { syntax: SortSyntax.signed } })
    expect(urlOf(url.encode(state, { defaults: { ...defaults, sort } }))).toBe("status=draft")
    expect(url.decode(new URLSearchParams("status=draft"), { keys: ["status"], defaults: { sort } }).sort).toEqual(sort)
    const backend = defineQueryCodec({ preset: QueryPreset.spring })
    expect(urlOf(backend.encode(state))).toBe("sort=number,desc&page=0&size=20&status=draft")
  })

  test("team tasks: `assignee` lists as `assigneeId=a,b`; tokens map to the app's values", () => {
    type TaskFilter = { assignee?: readonly string[]; due?: string }
    const backend = defineQueryCodec<TaskFilter>({
      preset: QueryPreset.rest,
      params: { assignee: { ...listParam({ join: "," }), name: "assigneeId" } },
    })
    const state = { filter: { assignee: ["me", "u7"], due: "overdue" }, search: "", sort: [], page: 1, size: 20 }
    const params = backend.encode(state)
    expect(urlOf(params)).toBe("page=1&size=20&assigneeId=me,u7&due=overdue")
    expect(backend.decode(params, { keys: ["assignee", "due"] })).toEqual(state)
    expect(backend.decode(new URLSearchParams("assigneeId=me&assigneeId=u7"), { keys: ["assignee"] }).filter).toEqual({
      assignee: ["me", "u7"],
    })

    const Assignee = { me: "me", unassigned: "unassigned" } as const
    const tokens = defineQueryCodec<{ assignee?: string }>({
      params: { assignee: tokenParam({ [Assignee.unassigned]: "none" }) },
    })
    expect(urlOf(tokens.encode({ filter: { assignee: Assignee.unassigned } }))).toBe("assignee=none")
    expect(tokens.decode(new URLSearchParams("assignee=none")).filter).toEqual({ assignee: Assignee.unassigned })
    expect(tokens.decode(new URLSearchParams("assignee=u7")).filter).toEqual({ assignee: "u7" })
  })

  test("flags: `1` or `true` read as true, `false` stays out unless it has a token", () => {
    const flag = flagParam()
    expect(flag.decode?.(["1"])).toBe(true)
    expect(flag.decode?.(["true"])).toBe(true)
    expect(flag.decode?.(["yes"])).toBeUndefined()
    expect(flag.encode?.(false)).toBeUndefined()
    const active = defineQueryCodec<{ active?: boolean }>({
      params: { active: { ...flagParam({ on: "true", off: "false" }), default: true } },
    })
    expect(urlOf(active.encode({ filter: { active: false } }))).toBe("active=false")
    expect(urlOf(active.encode({ filter: { active: true } }))).toBe("")
    expect(active.decode(new URLSearchParams("")).filter).toEqual({ active: true })
    const kept = defineQueryCodec<{ active?: boolean }>({
      params: { active: { ...flagParam(), default: true, omitDefault: false } },
    })
    expect(urlOf(kept.encode({ filter: { active: true } }))).toBe("active=1")
  })

  test("a prefix names every param; merge keeps the params it doesn't own", () => {
    const codec = ticketsUrl.withPrefix("tickets.")
    expect(codec.names).toEqual({
      search: "tickets.q",
      sort: "tickets.sort",
      page: "tickets.page",
      size: "tickets.size",
    })
    const current = new URLSearchParams("tab=open&tickets.status=closed&tickets.page=4")
    const next = codec.merge(current, { filter: { status: "open" }, page: 1 }, { defaults })
    expect(urlOf(next)).toBe("tab=open&tickets.status=open")
    expect(codec.owns("tickets.status", ["status"])).toBe(true)
    expect(codec.owns("status", ["status"])).toBe(false)
    expect(codec.keyOf("tickets.assignee")).toBe("assignee")
    expect(ticketsBackend.keyOf("assigneeId")).toBe("assignee")
    expect(ticketsBackend.keyOf("sort")).toBeUndefined()
  })

  test("a page or size that isn't a whole number takes the default", () => {
    const state = ticketsUrl.decode(new URLSearchParams("page=abc&size=-5"), { defaults })
    expect(state).toMatchObject({ page: 1, size: 20 })
  })
})
