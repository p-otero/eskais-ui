import { describe, expect, test } from "vitest"
import { z } from "zod"

import { AssigneeToken } from "../../src/entry/features.ts"
import { defineQueryCodec, flagParam, PageStyle, QueryPreset, SortSyntax } from "../../src/entry/auth.ts"
import {
  choiceField,
  data,
  datetimeField,
  defineResource,
  defineUrlState,
  defineValues,
  defineView,
  memoryRouter,
  memoryService,
  restService,
  SortDirection,
  textField,
  type ResourceService,
} from "../../src/index.ts"
import { springService } from "../../src/entry/spring.ts"
import { isOneOf } from "../../src/entry/blocks.ts"
import { queryOfSearch, resourceHandler } from "../../src/next/server/handler.ts"
import { signal } from "../fixtures.ts"

const ticketStatus = defineValues({ open: "Open", pending: "Pending", solved: "Solved", closed: "Closed" })

const ticket = z.object({
  id: z.number(),
  subject: z.string(),
  status: z.enum(["open", "pending", "solved", "closed"]),
  assignee: z.string(),
  slaDueAt: z.iso.datetime(),
})
type Ticket = z.infer<typeof ticket>
type TicketFilter = { status?: Ticket["status"]; assignee?: string }

const rows: Ticket[] = Array.from({ length: 45 }, (_, index) => ({
  id: index + 1,
  subject: `Ticket ${String(index + 1)}`,
  status: index % 3 === 0 ? "open" : "pending",
  assignee: index % 2 === 0 ? "me" : "u7",
  slaDueAt: new Date(Date.UTC(2027, 0, 1 + index)).toISOString(),
}))

const ticketsUrl = defineQueryCodec<TicketFilter>({
  sort: { syntax: SortSyntax.signed, aliases: { sla: "slaDueAt" } },
})
const ticketsBackend = defineQueryCodec<TicketFilter>({
  preset: QueryPreset.rest,
  params: { assignee: { name: "assigneeId" } },
})

const ticketsOver = (service: ResourceService<Ticket, number>) =>
  defineResource("tickets", {
    one: "Ticket",
    other: "Tickets",
    service,
    title: (row) => row.subject,
    fields: {
      id: data(z.number()),
      subject: textField({ required: true }),
      status: choiceField(ticketStatus, { required: true, filter: true }),
      assignee: textField({ required: true, filter: true }),
      slaDueAt: datetimeField({ required: true }),
    },
    defaultSort: [{ field: "slaDueAt", direction: SortDirection.asc }],
  })

function supportTickets() {
  const store = memoryService(ticket, { rows })
  const resource = ticketsOver(store)
  const handler = resourceHandler(resource, { service: store, query: ticketsBackend })
  const requests: string[] = []
  const client = restService<Ticket, number, TicketFilter>("/api/tickets", {
    query: ticketsBackend,
    fetch: async (input, init) => {
      const url = new URL(String(input), "http://app.test")
      requests.push(`${url.pathname}${url.search}`)
      const method = init?.method ?? "GET"
      if (!isOneOf(["GET"], method)) throw new Error(`No ${method} handler.`)
      return handler.GET(new Request(url, init), { params: Promise.resolve({}) })
    },
  })
  return { resource, client, requests }
}

describe("a list whose URL differs from the backend's", () => {
  test("support tickets: the address bar, the request and the backend's read all agree", async () => {
    const { resource, client, requests } = supportTickets()
    const router = memoryRouter("/tickets?status=open&assignee=me&sort=-sla&page=2")
    const view = defineView(resource, { codec: ticketsUrl, size: 5 })
    const detach = view.attach({ router })
    expect(view.getState()).toMatchObject({
      filter: { status: "open", assignee: "me" },
      sort: [{ field: "slaDueAt", direction: SortDirection.desc }],
      page: 2,
    })
    const page = await client.list(view.query(), { signal: signal() })
    expect(requests).toEqual(["/api/tickets?status=open&assigneeId=me&sort=slaDueAt%2Cdesc&size=5&page=2"])
    const expected = rows
      .filter((row) => row.status === "open" && row.assignee === AssigneeToken.me)
      .toSorted((a, b) => b.slaDueAt.localeCompare(a.slaDueAt))
      .slice(5, 10)
    expect(page.items.map((row) => row.id)).toEqual(expected.map((row) => row.id))

    view.setSort([{ field: "slaDueAt", direction: SortDirection.asc }])
    expect(router.location().search).toBe("?status=open&assignee=me")
    view.setFilter("status", "pending")
    view.setPage(3)
    expect(router.location().search).toBe("?page=3&status=pending&assignee=me")
    detach()
  })

  test("the route reads the backend grammar and keeps undeclared params as filters", () => {
    const { resource } = supportTickets()
    const query = queryOfSearch(
      resource,
      new URLSearchParams("assigneeId=u7&status=open&sort=slaDueAt,desc&sort=id&page=2&size=500&include=x"),
      100,
      ticketsBackend,
    )
    expect(query).toEqual({
      include: ["x"],
      filter: { assignee: "u7", status: "open" },
      search: undefined,
      sort: [
        { field: "slaDueAt", direction: SortDirection.desc },
        { field: "id", direction: SortDirection.asc },
      ],
      size: 100,
      position: { page: 2 },
    })
  })
})

describe("a backend that pages by offset and sorts with two params", () => {
  test("the address bar, the request and the backend's read agree", async () => {
    const offsetBackend = defineQueryCodec<TicketFilter>({
      page: { style: PageStyle.offset },
      sort: { syntax: SortSyntax.pair, directions: { asc: "ASC", desc: "DESC" } },
    })
    const store = memoryService(ticket, { rows })
    const resource = ticketsOver(store)
    const handler = resourceHandler(resource, { service: store, query: offsetBackend })
    const requests: string[] = []
    const client = restService<Ticket, number, TicketFilter>("/api/tickets", {
      query: offsetBackend,
      fetch: (input, init) => {
        const url = new URL(String(input), "http://app.test")
        requests.push(`${url.pathname}${url.search}`)
        return handler.GET(new Request(url, init), { params: Promise.resolve({}) })
      },
    })
    const router = memoryRouter("/tickets?sortField=slaDueAt&sortOrder=DESC&offset=10&limit=5")
    const view = defineView(resource, { codec: offsetBackend, size: 5 })
    const detach = view.attach({ router })
    expect(view.getState()).toMatchObject({ sort: [{ field: "slaDueAt", direction: SortDirection.desc }], page: 3 })
    const page = await client.list(view.query(), { signal: signal() })
    expect(requests).toEqual(["/api/tickets?sortField=slaDueAt&sortOrder=DESC&limit=5&offset=10"])
    const expected = rows.toSorted((a, b) => b.slaDueAt.localeCompare(a.slaDueAt)).slice(10, 15)
    expect(page.items.map((row) => row.id)).toEqual(expected.map((row) => row.id))
    expect(page.total).toBe(rows.length)
    view.setPage(4)
    expect(router.location().search).toBe("?sortField=slaDueAt&sortOrder=DESC&offset=15")
    detach()
  })

  test("a limit above the cap serves the cap's worth of rows from the requested offset", async () => {
    const offsetBackend = defineQueryCodec<TicketFilter>({ page: { style: PageStyle.offset } })
    const store = memoryService(ticket, { rows })
    const resource = ticketsOver(store)
    const handler = resourceHandler(resource, { service: store, query: offsetBackend, maxPageSize: 10 })
    const listAt = async (query: string) => {
      const url = `http://app.test/api/tickets?sort=id.asc&${query}`
      const response = await handler.GET(new Request(url), { params: Promise.resolve({}) })
      const body: unknown = await response.json()
      return body
    }
    const rowsFrom = (from: number, to: number) => ({ items: rows.slice(from, to), total: rows.length })

    expect(queryOfSearch(resource, new URLSearchParams("offset=20&limit=50"), 10, offsetBackend)).toMatchObject({
      size: 10,
      position: { page: 3 },
    })
    expect(await listAt("offset=20&limit=50")).toMatchObject(rowsFrom(20, 30))
    expect(await listAt("offset=7&limit=50")).toMatchObject(rowsFrom(7, 17))
    expect(await listAt("offset=38&limit=50")).toMatchObject(rowsFrom(38, 45))
    expect(await listAt("offset=30&limit=4")).toMatchObject(rowsFrom(30, 34))
    expect(await listAt("limit=50")).toMatchObject(rowsFrom(0, 10))
  })
})

type Product = { id: number; sku: string; name: string; unitPrice: number }
type ProductFilter = { lowStock?: boolean; category?: string }

describe("inventory products on Spring Data REST", () => {
  test("a 1-based `-price` URL lists from `/search/filter` 0-based with `unitPrice,desc` and reads `{ content, page }`", async () => {
    const calls: URL[] = []
    const service = springService<Product, number, ProductFilter>("/api/products", {
      paths: { list: "/api/products/search/filter" },
      query: defineQueryCodec<ProductFilter>({
        preset: QueryPreset.spring,
        sort: { aliases: { unitPrice: "price", stockOnHand: "onHand" } },
      }),
      fetch: (input) => {
        const url = new URL(String(input), "http://app.test")
        calls.push(url)
        if (url.pathname === "/api/products/7") return Promise.resolve(Response.json({ id: 7 }))
        return Promise.resolve(
          Response.json({
            content: [{ id: 7, sku: "WN-M6", name: "Wing nut", unitPrice: 2 }],
            page: { size: 20, number: 2, totalElements: 41, totalPages: 3 },
          }),
        )
      },
    })
    const url = defineQueryCodec<ProductFilter>({
      sort: { syntax: SortSyntax.signed },
      params: { lowStock: flagParam() },
    })
    const state = url.decode(new URLSearchParams("q=nut&lowStock=1&sort=-price&page=3"), {
      keys: ["lowStock", "category"],
      defaults: { size: 20 },
    })
    const page = await service.list(
      {
        filter: state.filter,
        search: state.search,
        sort: state.sort,
        size: state.size,
        position: { page: state.page },
      },
      { signal: signal() },
    )
    expect(calls[0]!.pathname).toBe("/api/products/search/filter")
    expect([...calls[0]!.searchParams]).toEqual([
      ["lowStock", "true"],
      ["q", "nut"],
      ["sort", "unitPrice,desc"],
      ["size", "20"],
      ["page", "2"],
    ])
    expect(page).toMatchObject({ total: 41, hasMore: false, hasPrevious: true })
    await service.get(7, { signal: signal() })
    expect(calls[1]!.pathname).toBe("/api/products/7")
  })
})

const KindParam = { room: "room", equipment: "equipment" } as const

describe("bookings: URL state that isn't a list", () => {
  const calendar = z.object({
    date: z.iso.date().default("2027-03-15"),
    kind: z.enum(KindParam).optional(),
    past: z.boolean().default(false),
  })

  test("`date`, `kind` and the flag `past=1` read and write through the schema", () => {
    const state = defineUrlState(calendar, { params: { past: flagParam() } })
    expect(state.parse("?date=2027-03-20&kind=room&past=1")).toEqual({
      date: "2027-03-20",
      kind: KindParam.room,
      past: true,
    })
    expect(state.parse("?date=someday&past=yes")).toEqual({ date: "2027-03-15", past: false })
    expect(state.write({ date: "2027-03-15", kind: KindParam.equipment, past: true }, "?view=week")).toBe(
      "?view=week&kind=equipment&past=1",
    )
    expect(state.write({ date: "2027-03-15", past: false })).toBe("")
  })

  test("a param can take another name and keep its default in the URL", () => {
    const state = defineUrlState(calendar, {
      key: "cal",
      params: { date: { name: "day", omitDefault: false }, past: { ...flagParam(), name: "history" } },
    })
    expect(state.write({ date: "2027-03-15", past: true })).toBe("?cal.day=2027-03-15&cal.history=1")
    expect(state.parse("?cal.day=2027-04-01&cal.history=true")).toEqual({ date: "2027-04-01", past: true })
  })

  test("the backend's `mine=true` and `active=true|false` come from the same params", () => {
    const backend = defineQueryCodec<{ mine?: boolean; active?: boolean }>({
      preset: QueryPreset.rest,
      params: { active: flagParam({ on: "true", off: "false" }) },
    })
    expect(backend.encode({ filter: { mine: true, active: false } }).toString()).toBe("mine=true&active=false")
  })
})
