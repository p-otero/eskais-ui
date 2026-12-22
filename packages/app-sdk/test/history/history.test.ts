import { describe, expect, test, vi } from "vitest"
import { z } from "zod"

import es from "../../locales/es.json"
import {
  ActionRefusedError,
  choiceField,
  TextFormat,
  ScreenKind,
  ResourceTab,
  createSession,
  data,
  defineApp,
  defineLocale,
  defineResource,
  defineValues,
  groupField,
  Hidden,
  linesField,
  memoryService,
  numberField,
  relationField,
  ResourceAction,
  textField,
  type ResourceCan,
} from "../../src/index.ts"
import { ChangeSide, isRecord } from "../../src/entry/blocks.ts"
import {
  diffSnapshots,
  historyWords,
  restHistory,
  RevisionKind,
  type HistorySource,
  type Revision,
} from "../../src/entry/history.ts"
import { historyEntries, readHistory } from "../../src/history/history.ts"
import { ValueType } from "../../src/core/constants.ts"
import { allowed, denied } from "../decisions.ts"

const status = defineValues({ draft: "Borrador", paid: "Pagado" })

const customer = z.object({ id: z.number(), name: z.string() })
const line = z.object({ id: z.number(), product: z.string().meta({ title: "Producto" }), qty: z.number() })
const order = z.object({
  id: z.number(),
  number: z.string().meta({ title: "Número" }),
  status: z.enum(["draft", "paid"]).meta({ title: "Estado" }),
  customerId: z.number().meta({ title: "Cliente" }),
  secret: z.string().meta({ title: "Clave" }),
  address: z.object({ city: z.string().meta({ title: "Ciudad" }) }),
  lines: z.array(line).meta({ title: "Líneas" }),
  updatedAt: z.string(),
  version: z.number(),
})
type Order = z.infer<typeof order>

const customers = defineResource("historyCustomers", {
  one: "Customer",
  other: "Customers",
  service: memoryService(customer, { rows: [{ id: 1, name: "Acme" }] }),
  title: (row) => row.name,
  fields: {
    id: data(z.number()),
    name: textField(),
  },
})

function ordersWith(history?: HistorySource<Order, number>, can?: ResourceCan<Order>) {
  return defineResource<Order>()("historyOrders", {
    one: "Order",
    other: "Orders",
    schema: order,
    service: memoryService(order, { rows: [] }),
    title: (row) => row.number,
    fields: {
      id: data(z.number()),
      number: textField({ label: "Número", column: false }),
      status: choiceField(status, { label: "Estado", required: true }),
      customerId: relationField(() => customers, {
        label: "Cliente",
        required: true,
        show: "name",
        load: true,
        column: false,
      }),
      secret: textField({ label: "Clave", format: TextFormat.password, column: false }),
      address: groupField({ city: textField({ label: "Ciudad" }) }, { required: true, column: false }),
      lines: linesField(
        { id: data(z.number()), product: textField({ label: "Producto" }), qty: numberField({ required: true }) },
        { label: "Líneas", required: true, column: false },
      ),
    },
    audit: { updatedAt: "updatedAt", ...(history ? { history } : {}) },
    ...(can === undefined ? {} : { can }),
  })
}

const base: Order = {
  id: 7,
  number: "P-7",
  status: "draft",
  customerId: 1,
  secret: "a",
  address: { city: "Lugo" },
  lines: [
    { id: 1, product: "Silla", qty: 1 },
    { id: 2, product: "Mesa", qty: 1 },
  ],
  updatedAt: "2026-12-01T10:00:00Z",
  version: 1,
}

const signal = () => new AbortController().signal

describe("diffSnapshots", () => {
  test("compares nested records key by key and rows by id; a row added or removed is one change", () => {
    const after: Order = {
      ...base,
      status: "paid",
      address: { city: "Vigo" },
      lines: [
        { id: 2, product: "Mesa", qty: 3 },
        { id: 3, product: "Lámpara", qty: 1 },
      ],
    }
    expect(diffSnapshots(base, after)).toEqual([
      { path: "status", before: "draft", after: "paid", hidden: false },
      { path: "address.city", before: "Lugo", after: "Vigo", hidden: false },
      { path: "lines", rows: ["1"], before: { id: 1, product: "Silla", qty: 1 }, hidden: false },
      { path: "lines.qty", rows: ["2"], before: 1, after: 3, hidden: false },
      { path: "lines", rows: ["3"], after: { id: 3, product: "Lámpara", qty: 1 }, hidden: false },
    ])
  })

  test("leaves ignored paths out and hides the values of hidden ones", () => {
    const after = { ...base, secret: "b", version: 2, updatedAt: "2026-12-02T10:00:00Z", number: "P-8" }
    expect(diffSnapshots(base, after, { ignore: ["version", "updatedAt"], hidden: ["secret"] })).toEqual([
      { path: "number", before: "P-7", after: "P-8", hidden: false },
      { path: "secret", hidden: true },
    ])
  })

  test("arrays without ids compare as a whole, and dates by their time", () => {
    expect(
      diffSnapshots({ tags: ["a"], at: new Date(0) }, { tags: ["a", "b"], at: "1970-01-01T00:00:00.000Z" }),
    ).toEqual([{ path: "tags", before: ["a"], after: ["a", "b"], hidden: false }])
  })
})

describe("historyEntries", () => {
  const orders = ordersWith()
  const revisions: Revision<Order>[] = [
    {
      id: 3,
      at: "2026-12-03T10:00:00Z",
      actor: { id: "u2", name: "Ana" },
      snapshot: { ...base, status: "paid", secret: "b", version: 3 },
    },
    { id: 2, at: "2026-12-02T10:00:00Z", snapshot: { ...base, number: "P-8", version: 2 } },
    { id: 1, at: "2026-12-01T10:00:00Z", snapshot: base },
  ]

  test("diffs consecutive snapshots without the audit stamps, the version or password fields' values", () => {
    const entries = historyEntries(orders, revisions, { complete: true })
    expect(entries.map((entry) => [entry.id, entry.kind])).toEqual([
      ["3", RevisionKind.updated],
      ["2", RevisionKind.updated],
      ["1", RevisionKind.created],
    ])
    expect(entries[0]?.changes).toEqual([
      { path: "number", before: "P-8", after: "P-7", hidden: false },
      { path: "status", before: "draft", after: "paid", hidden: false },
      { path: "secret", hidden: true },
    ])
    expect(entries[0]?.at).toEqual(new Date("2026-12-03T10:00:00Z"))
    expect(entries[2]?.changes.map((change) => change.path)).toContain("number")
  })

  test("leaves out the oldest snapshot while older pages remain, and keeps a change log as it came", () => {
    expect(historyEntries(orders, revisions, { complete: false }).map((entry) => entry.id)).toEqual(["3", "2"])
    const logged = historyEntries(
      orders,
      [
        {
          at: 0,
          kind: RevisionKind.removed,
          reason: "duplicado",
          changes: [
            { path: "secret", before: "x", after: "y" },
            { path: "updatedAt", before: "a", after: "b" },
          ],
        },
      ],
      { complete: false },
    )
    expect(logged).toMatchObject([
      { kind: RevisionKind.removed, reason: "duplicado", changes: [{ path: "secret", hidden: true }] },
    ])
    expect(logged[0]?.changes[0]).not.toHaveProperty("before")
  })

  test("hides a value only the record's page shows, also a relation's id", () => {
    const people = defineResource("people", {
      one: "Person",
      other: "People",
      service: memoryService(z.object({ id: z.number() }), { rows: [] }),
      title: (row) => row.name,
      fields: { id: data(z.number()), name: textField() },
    })
    const refusal = { readOnly: true, column: false, can: (): Hidden => Hidden } as const
    const staff = defineResource("staff", {
      one: "Member",
      other: "Staff",
      service: memoryService(z.object({ id: z.number() }), { rows: [] }),
      title: (row) => row.name,
      fields: {
        id: data(z.number()),
        name: textField(),
        salary: numberField(refusal),
        boss: relationField(() => people, { ...refusal, show: "name", input: "boss_id" }),
      },
    })
    const changes = ["name", "salary", "boss_id"].map((path) => ({ path, before: 1, after: 2 }))
    const [entry] = historyEntries(staff, [{ at: 0, changes }], {
      complete: true,
      session: defineApp({ resources: [staff] }).as({ id: 1, permissions: [] }),
    })
    expect(entry?.changes.map(({ path, hidden }) => [path, hidden])).toEqual([
      ["name", false],
      ["salary", true],
      ["boss_id", true],
    ])
  })

  test("with a session, hides the values of the fields and columns it may not see", () => {
    const money = "orders.money"
    const guarded = defineResource("guardedOrders", {
      one: "Order",
      other: "Orders",
      service: memoryService(order, { rows: [] }),
      title: (row) => row.number,
      fields: {
        id: data(z.number()),
        status: choiceField(status, { label: "Estado", readOnly: true, can: ({ has }) => has(money) || Hidden }),
        number: textField({ label: "Número", column: false }),
        address: groupField(
          { city: textField({ label: "Ciudad" }) },
          { required: true, column: false, can: ({ has }) => has(money) || Hidden },
        ),
        customerId: data(z.number().meta({ title: "Cliente" })),
        secret: data(z.string().meta({ title: "Clave" })),
        lines: data(z.array(line).meta({ title: "Líneas" })),
        updatedAt: data(z.string()),
        version: data(z.number()),
      },
    })
    const app = defineApp({ resources: [guarded] })
    const clerk = app.as({ id: 1, permissions: [] })
    const manager = app.as({ id: 2, permissions: [money] })
    const moved: Revision<Order>[] = [
      { id: 2, at: 2, snapshot: { ...base, number: "P-8", status: "paid", address: { city: "Vigo" } } },
      { id: 1, at: 1, snapshot: base },
    ]
    expect(historyEntries(guarded, moved, { complete: false, session: clerk })[0]?.changes).toEqual([
      { path: "number", before: "P-7", after: "P-8", hidden: false },
      { path: "status", hidden: true },
      { path: "address", hidden: true },
    ])
    expect(historyEntries(guarded, moved, { complete: false, session: manager })[0]?.changes).toEqual([
      { path: "number", before: "P-7", after: "P-8", hidden: false },
      { path: "status", before: "draft", after: "paid", hidden: false },
      { path: "address.city", before: "Lugo", after: "Vigo", hidden: false },
    ])
    const logged = historyEntries(
      guarded,
      [{ at: 0, changes: [{ path: "address.city", before: "Lugo", after: "Vigo" }] }],
      { complete: true, session: clerk },
    )
    expect(logged[0]?.changes).toEqual([{ path: "address.city", hidden: true }])
  })
})

describe("historyWords", () => {
  test("words changes with the resource's labels, values, relations and rows, in Spanish", () => {
    const locale = defineLocale("es", { messages: es })
    const orders = ordersWith().in(locale)
    const words = historyWords(orders, {
      relationTitle: (target, id) => (target.key === "historyCustomers" && id === 1 ? "Acme" : undefined),
    })
    expect(words.change({ path: "status", before: "draft", after: "paid", hidden: false })).toBe(
      "Estado: Borrador → Pagado",
    )
    expect(words.change({ path: "customerId", before: 2, after: 1, hidden: false })).toBe("Cliente: 2 → Acme")
    expect(words.change({ path: "number", after: "P-1", hidden: false })).toBe("Número: Sin valor → P-1")
    expect(words.change({ path: "secret", hidden: true })).toBe("Clave: cambiado (oculto)")
    expect(words.change({ path: "lines", rows: ["3"], after: { id: 3, product: "x", qty: 1 }, hidden: false })).toBe(
      "Se añadió Líneas #3",
    )
    expect(words.change({ path: "lines.qty", rows: ["2"], before: 1, after: 3, hidden: false })).toBe(
      "Qty (Líneas #2): 1 → 3",
    )
    expect(words.value({ path: "status", after: "paid", hidden: false }, ChangeSide.after)).toBe("Pagado")
    expect(words.kind(RevisionKind.created)).toBe("Alta")
    expect(words.actor({})).toBe("Alguien")
    expect(words.actor({ actor: { id: "u1", name: "Ana" } })).toBe("Ana")
  })

  test("words them in English by default", () => {
    const words = historyWords(ordersWith())
    expect(words.change({ path: "status", before: "draft", after: "paid", hidden: false })).toBe(
      "Estado: Borrador → Pagado",
    )
    expect(words.change({ path: "lines", rows: ["1"], before: { id: 1 }, hidden: false })).toBe("Removed Líneas #1")
    expect(words.kind(RevisionKind.removed)).toBe("Deleted")
  })
})

describe("restHistory", () => {
  test("reads the default shape page by page, with the session's token", async () => {
    const fetch = vi.fn((_url: string | URL | Request, _init?: RequestInit) =>
      Promise.resolve(
        Response.json({
          items: [
            { id: 2, at: "2026-12-02T10:00:00Z", actor: { id: "u1", name: "Ana" }, kind: "updated", snapshot: base },
            { id: 1, at: "not a date" },
            {
              id: 0,
              at: "2026-12-01T10:00:00Z",
              actor: "u2",
              changes: [{ path: "status", after: "draft" }, { nope: 1 }],
            },
          ],
          total: 3,
        }),
      ),
    )
    const source = restHistory<Order, number>({ url: (id) => `/api/orders/${String(id)}/revisions?full=1`, fetch })
    const session = { ...createSession({ user: null }), token: () => Promise.resolve("t0k") }
    const page = await source.list(7, { size: 20, position: { page: 2 } }, { signal: signal(), session })
    expect(String(fetch.mock.calls[0]?.[0])).toBe("/api/orders/7/revisions?full=1&size=20&page=2")
    expect(new Headers(fetch.mock.calls[0]?.[1]?.headers).get("authorization")).toBe("Bearer t0k")
    expect(page.total).toBe(3)
    expect(page.items).toEqual([
      { id: 2, at: "2026-12-02T10:00:00Z", actor: { id: "u1", name: "Ana" }, kind: "updated", snapshot: base },
      { id: 0, at: "2026-12-01T10:00:00Z", actor: { id: "u2" }, changes: [{ path: "status", after: "draft" }] },
    ])
  })

  test("maps any backend's shape and pages by cursor; a failed status rejects with its error", async () => {
    const fetch = vi.fn((url: string | URL | Request) =>
      Promise.resolve(
        String(url).includes("broken")
          ? Response.json({ message: "nope" }, { status: 500 })
          : Response.json({
              content: [{ rev: { number: 4, timestamp: 1_700_000_000_000 }, type: "DEL", entity: null, author: "ana" }],
              nextCursor: "c2",
            }),
      ),
    )
    const source = restHistory<Order, string>({
      url: (id) => `/audit/${id}`,
      fetch,
      cursor: true,
      read: (raw) =>
        isRecord(raw) && Array.isArray(raw.content) ? { items: raw.content, nextCursor: "c2" } : { items: [] },
      map: (raw) => {
        if (!isRecord(raw) || !isRecord(raw.rev) || typeof raw.rev.timestamp !== ValueType.number) return undefined
        return {
          id: Number(raw.rev.number),
          at: Number(raw.rev.timestamp),
          actor: { id: String(raw.author) },
          kind: raw.type === "DEL" ? RevisionKind.removed : RevisionKind.updated,
          snapshot: null,
        }
      },
    })
    expect(source.cursor).toBe(true)
    const page = await source.list(
      "a",
      { size: 5, position: { cursor: "c1", direction: "forward" } },
      { signal: signal() },
    )
    expect(String(fetch.mock.calls[0]?.[0])).toBe("/audit/a?size=5&cursor=c1")
    expect(page).toEqual({
      items: [{ id: 4, at: 1_700_000_000_000, actor: { id: "ana" }, kind: RevisionKind.removed, snapshot: null }],
      nextCursor: "c2",
    })
    await expect(source.list("broken", { size: 5, position: { page: 1 } }, { signal: signal() })).rejects.toThrow(
      "nope",
    )
  })
})

describe("readHistory", () => {
  const list = vi.fn(() => Promise.resolve({ items: [{ at: 0, changes: [] }] }))

  test("reads after the resource's can for history, and refuses with the reason without reading", async () => {
    const orders = ordersWith({ list }, { history: ({ has }) => has("orders.history") })
    const app = defineApp({ resources: [orders] })
    const admin = app.as({ id: 1, permissions: ["orders.history"] })
    const clerk = app.as({ id: 2, permissions: [] })
    expect(orders.check(ResourceAction.get, undefined, { session: clerk })).toEqual(allowed)
    expect(orders.check(ResourceAction.history, undefined, { session: admin })).toEqual(allowed)
    await expect(readHistory(orders, 7, { size: 10, position: { page: 1 } }, { session: admin })).resolves.toEqual({
      items: [{ at: 0, changes: [] }],
    })
    expect(list).toHaveBeenCalledWith(
      7,
      { size: 10, position: { page: 1 } },
      expect.objectContaining({ session: admin }),
    )
    list.mockClear()
    const refused = readHistory(
      orders,
      7,
      { size: 10, position: { page: 1 } },
      { session: clerk, notAllowed: "No puedes" },
    )
    await expect(refused).rejects.toBeInstanceOf(ActionRefusedError)
    await expect(refused).rejects.toThrow("history was refused: No puedes. [refused:history]")
    expect(list).not.toHaveBeenCalled()
  })

  test("a resource without audit.history refuses, also on its own check, in the resource's language", async () => {
    const orders = ordersWith()
    expect(orders.check(ResourceAction.history)).toEqual(denied("this resource keeps no history"))
    await expect(readHistory(orders, 7, { size: 10, position: { page: 1 } })).rejects.toThrow("keeps no history")
    expect(orders.in(defineLocale("es", { messages: es })).check(ResourceAction.history)).toEqual(
      denied("este recurso no guarda historial"),
    )
  })
})

describe("the history path", () => {
  test("is the record page's History tab for a resource with audit.history, and nothing without", () => {
    expect(ordersWith({ list: vi.fn() }).match("/historyOrders/7/history")).toEqual({
      screen: ScreenKind.detail,
      id: "7",
      tab: ResourceTab.history,
    })
    expect(ordersWith({ list: vi.fn() }).paths.tab(7, ResourceTab.history)).toBe("/historyOrders/7/history")
    expect(ordersWith().match("/historyOrders/7/history")).toBeUndefined()
  })
})
