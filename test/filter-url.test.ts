import { describe, expect, test } from "vitest"

import { arraySource } from "@/lib/array-source"
import { defineFilters, type FilterValues } from "@/lib/filter-schema"
import { createUrlCodec, type PageUrlState } from "@/lib/filter-url"
import { UrlPageStyle, UrlSortSyntax } from "@/lib/url-grammar"

const schema = defineFilters({
  q: { kind: "text", label: "Search" },
  status: {
    kind: "options",
    label: "Status",
    multiple: true,
    options: [
      { value: "open", label: "Open" },
      { value: "closed", label: "Closed" },
      { value: "a,b\\c", label: "Odd" },
    ],
  },
  priority: { kind: "options", label: "Priority", options: [{ value: "high", label: "High" }] },
  archived: { kind: "boolean", label: "Archived" },
  amount: { kind: "number", label: "Amount" },
  due: { kind: "date", label: "Due" },
  created: { kind: "dateRange", label: "Created" },
  owner: { kind: "remoteOption", label: "Owner", source: arraySource([]), getLabel: String, multiple: true },
})

type Values = FilterValues<typeof schema>
const codec = createUrlCodec(schema)

function state(filter: Values, rest: Partial<PageUrlState<Values>> = {}): PageUrlState<Values> {
  return { filter, sort: [], page: 1, size: 25, ...rest }
}

describe("fields format", () => {
  test("writes readable params and leaves defaults out", () => {
    const params = codec.encode(
      state(
        {
          q: "fix login",
          status: ["open", "closed"],
          created: { from: "2026-01-01", to: "2026-02-01" },
          amount: { op: "gte", value: 10 },
        },
        { page: 2, size: 50, sort: [{ field: "name", direction: "asc" }] },
      ),
    )
    expect(decodeURIComponent(params.toString())).toBe(
      "q=fix+login&status=open,closed&amount=gte:10&created=2026-01-01..2026-02-01&sort=name.asc&page=2&size=50",
    )
  })

  test("round-trips every kind exactly, both ways", () => {
    const cases: PageUrlState<Values>[] = [
      state({}),
      state({ q: "ñ & 日本 ?=#", status: ["a,b\\c", "open"], priority: "high", archived: false }),
      state({ amount: { op: "between", min: -1.5, max: 20 }, due: "2026-03-01" }),
      state({ amount: { op: "eq", value: 0 }, created: { to: "2026-02-01" }, owner: ["u,1", "u2"] }),
      state({ created: { from: "2026-01-01T10:00:00.000Z" } }, { cursor: "abc==", size: 10 }),
      state(
        { archived: true },
        {
          sort: [
            { field: "a", direction: "desc" },
            { field: "b.c", direction: "asc" },
          ],
          page: 7,
        },
      ),
    ]
    for (const original of cases) {
      const params = codec.encode(original)
      const decoded = codec.decode(new URLSearchParams(params.toString()))
      expect(decoded).toEqual(original)
      expect(codec.encode(decoded).toString()).toBe(params.toString())
    }
  })

  test("drops what doesn't fit the schema: tampered URLs", () => {
    const decoded = codec.decode(
      new URLSearchParams(
        "status=open,deleted&priority=urgent&archived=maybe&amount=gte:abc&created=2026&page=-3&size=1e9x&sort=name.asc,x;drop.desc&password=1",
      ),
    )
    expect(decoded).toEqual(state({ status: ["open"] }, { sort: [{ field: "name", direction: "asc" }] }))
  })
})

describe("encoded format", () => {
  test("a $where with or groups goes in one param and round-trips", () => {
    const original = state({
      archived: true,
      $where: {
        or: [
          { field: "status", op: "eq", value: "open" },
          { field: "amount", op: "gt", value: 5 },
        ],
      },
    })
    const params = codec.encode(original)
    expect([...params.keys()]).toEqual(["f"])
    expect(codec.decode(params)).toEqual(original)
  })

  test("format: 'encoded' packs every filter, keeping paging readable", () => {
    const packed = createUrlCodec(schema, { format: "encoded" })
    const original = state({ q: "日本", status: ["open"] }, { page: 3 })
    const params = packed.encode(original)
    expect([...params.keys()]).toEqual(["f", "page"])
    expect(packed.decode(params)).toEqual(original)
    expect(packed.decode(new URLSearchParams("f=%%%not-base64"))).toEqual(state({}))
  })
})

test("prefix and merge keep other params; clashing names are refused", () => {
  const tasks = createUrlCodec(schema, { prefix: "t.", defaults: { size: 10 } })
  const merged = tasks.merge(
    new URLSearchParams("tab=board&t.page=4&t.q=old"),
    state({ q: "new" }, { size: 10, page: 1 }),
  )
  expect(merged.toString()).toBe("tab=board&t.q=new")
  expect(tasks.owns("t.status")).toBe(true)
  expect(tasks.owns("tab")).toBe(false)
  expect(() => createUrlCodec(defineFilters({ page: { kind: "boolean", label: "Page" } }))).toThrow(/clashes/)
})

describe("grammar", () => {
  const tickets = defineFilters({
    search: { kind: "text", label: "Search" },
    status: {
      kind: "options",
      label: "Status",
      options: [
        { value: "open", label: "Open" },
        { value: "pending", label: "Pending" },
      ],
    },
    assignee: { kind: "remoteOption", label: "Assignee", source: arraySource([]), getLabel: String },
    lowStock: { kind: "boolean", label: "Low stock" },
  })
  type Tickets = FilterValues<typeof tickets>
  const ticketState = (filter: Tickets, rest: Partial<PageUrlState<Tickets>> = {}): PageUrlState<Tickets> => ({
    filter,
    sort: [],
    page: 1,
    size: 20,
    ...rest,
  })

  test("support tickets: `q`, `assignee`, `-sla` and a 1-based page, with `slaDueAt` in the state", () => {
    const grammarCodec = createUrlCodec(tickets, {
      defaults: { size: 20 },
      grammar: { search: "q", sort: { syntax: "signed", aliases: { sla: "slaDueAt" } } },
    })
    const params = new URLSearchParams("q=printer&status=open&assignee=me&sort=-sla&page=2")
    const decoded = grammarCodec.decode(params)
    expect(decoded).toEqual(
      ticketState(
        { search: "printer", status: "open", assignee: "me" },
        { sort: [{ field: "slaDueAt", direction: "desc" }], page: 2 },
      ),
    )
    expect(grammarCodec.encode(decoded).toString()).toBe("q=printer&status=open&assignee=me&sort=-sla&page=2")
    expect(grammarCodec.owns("q")).toBe(true)
    expect(grammarCodec.owns("search")).toBe(false)
  })

  test("inventory products: `lowStock=1` and a 0-based page under other names", () => {
    const grammarCodec = createUrlCodec(tickets, {
      defaults: { size: 20 },
      grammar: {
        preset: "spring",
        params: {
          lowStock: {
            encode: (value) => (value ? "1" : undefined),
            decode: ([value]) => (value === "1" ? true : undefined),
          },
        },
        page: { name: "p", size: "per" },
      },
    })
    const original = ticketState(
      { lowStock: true },
      {
        sort: [
          { field: "name", direction: "asc" },
          { field: "price", direction: "desc" },
        ],
        page: 3,
        size: 50,
      },
    )
    const params = grammarCodec.encode(original)
    expect(decodeURIComponent(params.toString())).toBe("lowStock=1&sort=name,asc&sort=price,desc&p=2&per=50")
    expect(grammarCodec.decode(params)).toEqual(original)
    expect(grammarCodec.decode(new URLSearchParams("lowStock=yes&p=-1")).filter).toEqual({})
  })

  test("a sort field that isn't a plain name is dropped, whatever the syntax", () => {
    const grammarCodec = createUrlCodec(tickets, { grammar: { sort: { syntax: "signed" } } })
    expect(grammarCodec.decode(new URLSearchParams("sort=-a b,name")).sort).toEqual([
      { field: "name", direction: "asc" },
    ])
  })

  describe("offset paging", () => {
    const offsetCodec = createUrlCodec(tickets, {
      defaults: { size: 20 },
      grammar: { page: { style: UrlPageStyle.offset } },
    })

    test("round-trips a page as `offset` and `limit`", () => {
      const original = ticketState({ status: "open" }, { page: 3, size: 25 })
      const params = offsetCodec.encode(original)
      expect(params.toString()).toBe("status=open&offset=50&limit=25")
      expect(offsetCodec.decode(params)).toEqual(original)
      expect(offsetCodec.encode(ticketState({})).toString()).toBe("")
      expect(offsetCodec.owns("offset")).toBe(true)
      expect(offsetCodec.owns("page")).toBe(false)
    })

    test("an offset inside a page reads as that page, and a bad one as the first", () => {
      expect(offsetCodec.decode(new URLSearchParams("offset=30&limit=25"))).toMatchObject({ page: 2, size: 25 })
      expect(offsetCodec.decode(new URLSearchParams("offset=19"))).toMatchObject({ page: 1, size: 20 })
      expect(offsetCodec.decode(new URLSearchParams("offset=20"))).toMatchObject({ page: 2, size: 20 })
      expect(offsetCodec.decode(new URLSearchParams("offset=-5")).page).toBe(1)
      expect(offsetCodec.decode(new URLSearchParams("offset=2.5")).page).toBe(1)
    })

    test("takes its own names", () => {
      const named = createUrlCodec(tickets, {
        grammar: { page: { style: UrlPageStyle.offset, name: "skip", size: "take" } },
      })
      const original = ticketState({}, { page: 2, size: 10 })
      const params = named.encode(original)
      expect(params.toString()).toBe("skip=10&take=10")
      expect(named.decode(params)).toEqual(original)
    })
  })

  describe("pair sort", () => {
    const columns = [
      { field: "name", direction: "asc" },
      { field: "slaDueAt", direction: "desc" },
    ] as const

    test("writes the first column only by default", () => {
      const pairCodec = createUrlCodec(tickets, {
        defaults: { size: 20 },
        grammar: { sort: { syntax: UrlSortSyntax.pair, aliases: { sla: "slaDueAt" } } },
      })
      const params = pairCodec.encode(ticketState({}, { sort: columns }))
      expect(params.toString()).toBe("sortField=name&sortOrder=asc")
      expect(pairCodec.decode(params)).toEqual(ticketState({}, { sort: [columns[0]] }))
      const one = ticketState({}, { sort: [{ field: "slaDueAt", direction: "desc" }] })
      expect(pairCodec.encode(one).toString()).toBe("sortField=sla&sortOrder=desc")
      expect(pairCodec.decode(pairCodec.encode(one))).toEqual(one)
      expect(pairCodec.owns("sortOrder")).toBe(true)
    })

    test("repeats a pair per column with `repeat`", () => {
      const pairCodec = createUrlCodec(tickets, {
        defaults: { size: 20 },
        grammar: { sort: { syntax: UrlSortSyntax.pair, repeat: true, aliases: { sla: "slaDueAt" } } },
      })
      const original = ticketState({}, { sort: columns, page: 2 })
      const params = pairCodec.encode(original)
      expect(params.toString()).toBe("sortField=name&sortOrder=asc&sortField=sla&sortOrder=desc&page=2")
      expect(pairCodec.decode(params)).toEqual(original)
    })

    test("reads its direction words in any case, under its own names", () => {
      const pairCodec = createUrlCodec(tickets, {
        defaults: { size: 20, sort: [{ field: "name", direction: "asc" }] },
        grammar: {
          sort: {
            syntax: UrlSortSyntax.pair,
            name: "orderBy",
            order: "dir",
            repeat: true,
            directions: { asc: "Ascending", desc: "Descending" },
          },
        },
      })
      const original = ticketState({}, { sort: [{ field: "price", direction: "desc" }] })
      const params = pairCodec.encode(original)
      expect(params.toString()).toBe("orderBy=price&dir=Descending")
      expect(pairCodec.decode(params)).toEqual(original)
      const mixed = "orderBy=a&dir=DESCENDING&orderBy=b&dir=ascending&orderBy=c&dir=up&orderBy=d"
      expect(pairCodec.decode(new URLSearchParams(mixed)).sort).toEqual([
        { field: "a", direction: "desc" },
        { field: "b", direction: "asc" },
        { field: "d", direction: "asc" },
      ])
      expect(pairCodec.decode(new URLSearchParams("orderBy=a&dir=DESC")).sort).toEqual([
        { field: "a", direction: "desc" },
      ])
      expect(pairCodec.decode(new URLSearchParams("orderBy=a b&dir=asc")).sort).toEqual([])
      expect(pairCodec.decode(new URLSearchParams()).sort).toEqual([{ field: "name", direction: "asc" }])
      const cleared = pairCodec.encode(ticketState({}))
      expect(cleared.toString()).toBe("orderBy=")
      expect(pairCodec.decode(cleared).sort).toEqual([])
    })

    test("works with offset paging, as a backend that takes both", () => {
      const both = createUrlCodec(tickets, {
        defaults: { size: 20 },
        grammar: {
          page: { style: UrlPageStyle.offset },
          sort: { syntax: UrlSortSyntax.pair, directions: { asc: "ASC", desc: "DESC" } },
        },
      })
      const original = ticketState({ search: "x" }, { sort: [columns[1]], page: 4, size: 10 })
      const params = both.encode(original)
      expect(params.toString()).toBe("search=x&sortField=slaDueAt&sortOrder=DESC&offset=30&limit=10")
      expect(both.decode(params)).toEqual(original)
    })
  })
})
