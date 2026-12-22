import { describe, expect, test } from "vitest"
import { z } from "zod"

import {
  data,
  defineResource,
  ErrorReason,
  HttpMethod,
  ifMatchVersion,
  memoryService,
  numberField,
  restService,
  textField,
  type ResourceService,
  type WritableService,
} from "../../src/index.ts"
import { isOneOf } from "../../src/entry/blocks.ts"
import { resourceHandler } from "../../src/next/server/handler.ts"
import type { RouteParams } from "../../src/next/screen.ts"
import { failure, signal } from "../fixtures.ts"

const Owner = { me: "me", other: "other" } as const

const project = z.object({ id: z.number(), name: z.string() })
const task = z.object({
  id: z.number(),
  projectId: z.number(),
  title: z.string(),
  ownerId: z.string(),
  note: z.string(),
})
type Project = z.infer<typeof project>
type Task = z.infer<typeof task>

function workspace(rowRule = false) {
  const backend = memoryService<Task, number>(task, {
    rows: [
      { id: 1, projectId: 7, title: "Copy", ownerId: Owner.me, note: "a" },
      { id: 2, projectId: 7, title: "Logo", ownerId: Owner.other, note: "b" },
      { id: 7, projectId: 7, title: "Plan", ownerId: Owner.me, note: "c" },
      { id: 12, projectId: 8, title: "Launch", ownerId: Owner.me, note: "d" },
    ],
  })
  const projects = defineResource("projects", {
    one: "Project",
    other: "Projects",
    service: memoryService<Project, number>(project, { rows: [{ id: 7, name: "Site" }] }),
    title: (row) => row.name,
    fields: {
      id: data(z.number()),
      name: textField(),
    },
  })
  const ownsIt = ({ row }: { row: Task | undefined }) =>
    !rowRule || row === undefined || row.ownerId === Owner.me || { allowed: false as const, reason: "Not yours." }
  const tasks = defineResource("tasks", {
    one: "Task",
    other: "Tasks",
    service: backend,
    title: (row) => row.title,
    fields: {
      id: data(z.number()),
      title: textField(),
      projectId: data(z.number()),
      ownerId: data(z.string()),
      note: data(z.string()),
    },
    can: { get: ownsIt, create: ownsIt, update: ownsIt, remove: ownsIt },
    scope: { parent: () => projects, key: "projectId" },
  })
  const handler = resourceHandler(tasks, { service: backend })
  const call = async (method: HttpMethod, path: string, params: RouteParams, body?: unknown) => {
    const response = await handler[method](
      new Request(`http://app.test${path}`, {
        method,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
      { params: Promise.resolve(params) },
    )
    return { status: response.status, body: (await response.json()) as unknown }
  }
  return { backend, call }
}

describe("resourceHandler under a parent's route param", () => {
  test("reads the id from the catch-all and the parent from its own param", async () => {
    const { backend, call } = workspace()
    const listed = await call(HttpMethod.get, "/api/projects/7/tasks", { projectId: "7" })
    expect(listed.body).toMatchObject({ items: [{ id: 1 }, { id: 2 }, { id: 7 }] })
    expect((await call(HttpMethod.get, "/api/projects/7/tasks/12", { projectId: "7", id: ["12"] })).status).toBe(404)
    const moved = await call(
      HttpMethod.patch,
      "/api/projects/7/tasks/12",
      { projectId: "7", id: ["12"] },
      { title: "x" },
    )
    expect(moved.status).toBe(404)
    expect(backend.rows().find((row) => row.id === 7)?.title).toBe("Plan")
    const saved = await call(
      HttpMethod.patch,
      "/api/projects/8/tasks/12",
      { projectId: "8", id: ["12"] },
      { title: "Go" },
    )
    expect(saved.body).toMatchObject({ id: 12, title: "Go" })
    const created = await call(
      HttpMethod.post,
      "/api/projects/7/tasks",
      { projectId: "7" },
      { title: "New", ownerId: Owner.me, note: "e" },
    )
    expect(created).toMatchObject({ status: 201, body: { projectId: 7, title: "New" } })
  })
})

describe("resourceHandler's row checks", () => {
  test("a list leaves out the rows can refuses and filters only on what the resource shows", async () => {
    const { call } = workspace(true)
    const listed = await call(HttpMethod.get, "/api/projects/7/tasks", { projectId: "7" })
    expect(listed.body).toMatchObject({ items: [{ id: 1 }, { id: 7 }] })
    expect((await call(HttpMethod.get, "/api/projects/7/tasks?ownerId=other", { projectId: "7" })).status).toBe(422)
    expect((await call(HttpMethod.get, "/api/projects/7/tasks?note=b", { projectId: "7" })).status).toBe(422)
    expect((await call(HttpMethod.get, "/api/projects/7/tasks?title=Copy", { projectId: "7" })).status).toBe(200)
  })

  test("an update is checked against the row it makes, and can't move the id or the parent", async () => {
    const { backend, call } = workspace(true)
    const params = { projectId: "7", id: ["1"] }
    const given = await call(HttpMethod.patch, "/api/projects/7/tasks/1", params, { ownerId: Owner.other })
    expect(given).toMatchObject({ status: 403, body: { detail: "Not yours." } })
    expect((await call(HttpMethod.patch, "/api/projects/7/tasks/1", params, { id: 2 })).status).toBe(422)
    expect((await call(HttpMethod.patch, "/api/projects/7/tasks/1", params, { projectId: 8 })).status).toBe(422)
    expect(backend.rows().find((row) => row.id === 1)).toMatchObject({ ownerId: Owner.me, projectId: 7 })
  })

  test("a create is checked against the new row", async () => {
    const { backend, call } = workspace(true)
    const refused = await call(
      HttpMethod.post,
      "/api/projects/7/tasks",
      { projectId: "7" },
      { title: "x", ownerId: Owner.other, note: "e" },
    )
    expect(refused.status).toBe(403)
    expect(backend.rows()).toHaveLength(4)
  })
})

const product = z.object({ id: z.string(), name: z.string(), stock: z.number() })
type Product = z.infer<typeof product>

function versioned(get?: (backend: WritableService<Product, string>) => ResourceService<Product, string>["get"]) {
  const backend = memoryService<Product, string>(product, {
    rows: [{ id: "chair", name: "Chair", stock: 3 }],
    versioned: true,
  })
  const methods = [HttpMethod.get, HttpMethod.patch] as const
  const client = restService<Product, string>("/api/products", {
    version: ifMatchVersion(),
    fetch: async (input, init) => {
      const url = new URL(String(input), "http://app.test")
      const method = init?.method ?? HttpMethod.get
      if (!isOneOf(methods, method)) throw new Error(`No ${method} handler.`)
      const id = url.pathname.split("/").slice(3).map(decodeURIComponent)
      return handler[method](new Request(url, init), { params: Promise.resolve({ id }) })
    },
  })
  const products = defineResource<Product>()("products", {
    one: "Product",
    other: "Products",
    schema: product,
    service: client,
    title: (row) => row.name,
    fields: {
      id: data(z.string()),
      name: textField(),
      stock: numberField({ required: true }),
    },
    ...(get ? { concurrency: { version: (row: Product) => String(row.stock) } } : {}),
  })
  const handler = resourceHandler(products, { service: get ? { ...backend, get: get(backend) } : backend })
  return { backend, client, products }
}

describe("resourceHandler's ids and versions", () => {
  test("an id with a % is read once, as the route param gives it", async () => {
    const backend = memoryService<Product, string>(product, {
      rows: [
        { id: "50%off", name: "Sale", stock: 1 },
        { id: "a b", name: "Space", stock: 1 },
      ],
    })
    const products = defineResource("products", {
      one: "Product",
      other: "Products",
      service: backend,
      title: (row) => row.name,
      fields: {
        id: data(z.string()),
        name: textField(),
        stock: numberField({ required: true }),
      },
    })
    const handler = resourceHandler(products)
    const read = (id: string) =>
      handler.GET(new Request("http://app.test/api/products/x"), { params: Promise.resolve({ id: [id] }) })
    const sale = await read("50%off")
    expect(sale.status).toBe(200)
    expect(await sale.json()).toMatchObject({ id: "50%off" })
    expect((await read("a%20b")).status).toBe(404)
  })

  test("sends the record's version as its ETag, which ifMatchVersion sends back", async () => {
    const { backend, client, products } = versioned()
    const read = await client.get("chair", { signal: signal() })
    const version = products.versionOf(read)
    expect(version).toMatch(/^".+"$/u)
    await backend.update("chair", { stock: 2 }, { signal: signal() })
    const stale = await failure(client.update("chair", { name: "Stool" }, { signal: signal(), version }))
    expect(stale.reason).toBe(ErrorReason.editConflict)
    const current = await client.get("chair", { signal: signal() })
    const saved = await client.update(
      "chair",
      { name: "Stool" },
      { signal: signal(), version: products.versionOf(current) },
    )
    expect(saved).toMatchObject({ name: "Stool", stock: 2 })
  })

  test("a write between the version check and the update fails instead of being lost", async () => {
    const { backend, client } = versioned((service) => async (id, context) => {
      const row = await service.get(id, context)
      await service.update(id, { name: "Bench" }, { signal: signal() })
      return row
    })
    const stale = await failure(client.update("chair", { stock: 9 }, { signal: signal(), version: "3" }))
    expect(stale.reason).toBe(ErrorReason.editConflict)
    expect(backend.rows()[0]).toMatchObject({ name: "Bench", stock: 3 })
  })
})
