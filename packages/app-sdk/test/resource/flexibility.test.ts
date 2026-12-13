import { describe, expect, test } from "vitest"
import { z } from "zod"

import {
  defineAction,
  hasMany,
  memoryService,
  readOnlyService,
  ResourceAction,
  ResourceScreen,
  ServiceErrorKind,
  PagePositionKind,
  type ReadService,
} from "../../src/index.ts"
import { defineResource } from "../../src/resource/resource.ts"
import { failure, signal } from "../fixtures.ts"

const repo = z.object({ id: z.number(), name: z.string(), stars: z.number() })
type Repo = z.infer<typeof repo>

const List = () => null
const Create = () => null
const Edit = () => null

class GitHubRepos implements ReadService<Repo, number> {
  capabilities = { position: PagePositionKind.page }
  rows: Repo[] = [{ id: 1, name: "eskais-ui", stars: 9 }]
  list() {
    return Promise.resolve({ items: this.rows, total: this.rows.length })
  }
  get(id: number) {
    return Promise.resolve(this.rows.find((row) => row.id === id) ?? this.rows[0]!)
  }
}

describe("readOnlyService", () => {
  test("reads through the service, even a class's methods", async () => {
    const service = readOnlyService(new GitHubRepos())
    const page = await service.list({ filter: {}, sort: [], size: 20, position: { page: 1 } }, { signal: signal() })
    expect(page.items.map((row) => row.name)).toEqual(["eskais-ui"])
    expect((await service.get(1, { signal: signal() })).stars).toBe(9)
    expect(service.capabilities.readOnly).toBe(true)
  })

  test("refuses every write on its resource with the reason, and throws forbidden from the service", async () => {
    const repos = defineResource<Repo>()({ key: "repos", service: readOnlyService(new GitHubRepos()) })
    for (const action of [ResourceAction.create, ResourceAction.update, ResourceAction.remove, ResourceAction.import])
      expect(repos.check(action)).toEqual({ allowed: false, reason: "this resource is read-only" })
    expect(repos.check(ResourceAction.list)).toBe(true)
    expect(repos.check(ResourceAction.get)).toBe(true)
    const error = await failure(repos.service.create({ name: "x" }, { signal: signal() }))
    expect(error.kind).toBe(ServiceErrorKind.forbidden)
  })
})

describe("detail and routes", () => {
  const line = z.object({ id: z.number(), orderId: z.number() })
  const lines = defineResource<z.infer<typeof line>>()({ key: "lines", service: memoryService(line, { rows: [] }) })
  const orders = defineResource<{ id: number; number: string }>()({
    key: "orders",
    service: memoryService(z.object({ id: z.number(), number: z.string() }), { rows: [] }),
    relations: { lines: hasMany(() => lines, { foreignKey: "orderId" }) },
    detail: {
      tabs: [{ id: "tracking", label: "Envío", content: (row) => row.number }],
      sections: [{ id: "notes", title: "Notas", content: (row) => row.id }],
      aside: (row) => row.number,
    },
    routes: { base: "pedidos", list: List, create: { segment: "nuevo", screen: Create }, edit: Edit },
  })

  test("puts each own tab on a real path, as the hasMany tabs are", () => {
    expect(orders.match("/pedidos/7/tracking")).toEqual({ screen: ResourceScreen.detail, id: "7", tab: "tracking" })
    expect(orders.match("/pedidos/7/lines")).toEqual({ screen: ResourceScreen.detail, id: "7", tab: "lines" })
    expect(orders.match("/pedidos/7/other")).toBeUndefined()
    expect(orders.paths.tab(7, "tracking")).toBe("/pedidos/7/tracking")
    expect(orders.detail.tabs.map((tab) => tab.label)).toEqual(["Envío"])
    expect(orders.detail.sections[0]?.title).toBe("Notas")
    expect(orders.detail.aside?.({ id: 7, number: "A-7" })).toBe("A-7")
  })

  test("replaces any screen, with or without a segment of its own", () => {
    expect(orders.routes).toEqual({ base: "pedidos", create: "nuevo", edit: "edit" })
    expect(orders.screens).toEqual({ list: List, create: Create, edit: Edit })
    expect(orders.match("/pedidos/nuevo")).toEqual({ screen: ResourceScreen.create })
  })
})

describe("defineAction invalidates", () => {
  test("refreshes its resource and the ones it names, also given lazily", () => {
    const schema = z.object({ id: z.number() })
    const a = defineResource<{ id: number }>()({ key: "a", service: memoryService(schema, { rows: [] }) })
    const b = defineResource<{ id: number }>()({ key: "b", service: memoryService(schema, { rows: [] }) })
    const eager = defineAction({ id: "a.x", resource: a, invalidates: [b, a], run: () => Promise.resolve() })
    expect(eager.refreshes()).toEqual([a, b])
    const lazy = defineAction({ id: "a.y", resource: a, invalidates: () => [b], run: () => Promise.resolve() })
    expect(lazy.refreshes()).toEqual([a, b])
  })
})
