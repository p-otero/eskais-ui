// Spec: @vitest-environment node

import { describe, expect, test } from "vitest"

import {
  createSession,
  defineApp,
  defineResource,
  HttpMethod,
  Idempotency,
  restService,
  type CanContext,
  type ResourceCan,
} from "../../src/index.ts"
import { springService } from "../../src/entry/spring.ts"
import { isOneOf, isRecord } from "../../src/entry/blocks.ts"
import { resourceHandler } from "../../src/next/server/handler.ts"
import { backendContract, type ContractActor } from "../../src/testing/index.ts"
import { runContract } from "../../src/testing/backend-contract.ts"
import { customerFields } from "../customer-fields.ts"
import { backoffice, customer, CustomerStatus, type Customer } from "../fixtures.ts"

const methods = ["GET", "POST", "PATCH", "PUT", "DELETE"] as const
const viewer = "viewer"
const manager = "manager"
const auditor = "auditor"
const blockedReason = "A blocked customer is read-only."

type User = { id: number; permissions: readonly string[] }

const read = ({ has }: CanContext) => has("customers.read")

const canAs = (reason: string, lenient = false): ResourceCan<Customer> => {
  const write = ({ has }: CanContext) => lenient || has("customers.write")
  return {
    list: read,
    get: read,
    create: write,
    update: (context) =>
      write(context) && (context.row?.status !== CustomerStatus.blocked || { allowed: false, reason }),
    remove: write,
    export: write,
    import: write,
  }
}

function backend(options: { lenient?: boolean; reason?: string } = {}) {
  const fixtures = backoffice()
  const served = defineResource<Customer>()("customers", {
    one: "Customer",
    other: "Customers",
    schema: customer,
    service: fixtures.customerService,
    title: (row) => row.name,
    fields: customerFields,
    can: canAs(options.reason ?? blockedReason, options.lenient),
  })
  const readOnly = createSession({ user: { id: 9 }, permissions: ["customers.read"] })
  const writer = createSession({ user: { id: 8 }, permissions: ["customers.read", "customers.write"] })
  const handlers = {
    [viewer]: resourceHandler(served, { service: fixtures.customerService, session: () => readOnly }),
    [manager]: resourceHandler(served, { service: fixtures.customerService, session: () => writer }),
  }
  const fetch = (request: Request) => {
    const url = new URL(request.url)
    const id = url.pathname.split("/").slice(3)
    const method = request.method
    if (!isOneOf(methods, method)) throw new Error(`No ${method} handler.`)
    const handler = request.headers.get("x-actor") === manager ? handlers[manager] : handlers[viewer]
    return handler[method](request, { params: Promise.resolve(id.length === 0 ? {} : { id }) })
  }
  const customers = defineResource<Customer>()("customers", {
    one: "Customer",
    other: "Customers",
    schema: customer,
    service: restService<Customer, number>("/api/customers"),
    title: (row) => row.name,
    fields: customerFields,
    can: canAs(blockedReason),
  })
  const app = defineApp<User>({ resources: [customers] })
  return { app, fetch }
}

const actors: Record<string, ContractActor> = {
  [manager]: { headers: { "x-actor": manager }, user: { id: 1, permissions: ["customers.read", "customers.write"] } },
  [viewer]: { headers: { "x-actor": viewer }, user: { id: 2, permissions: ["customers.read"] } },
  [auditor]: {
    headers: { "x-actor": viewer },
    session: createSession({ user: { id: 3 }, permissions: ["customers.read"] }),
  },
}

describe("backendContract", () => {
  test("a backend that keeps the contract passes every case, for each way the app decides", async () => {
    const { app, fetch } = backend()
    const cases = backendContract(app, { fetch, actors })
    expect(cases.map((each) => each.name)).toEqual([
      "customers: the list and one record answer rows the schema reads",
      "customers: a create the schema refuses answers 422 by field",
      "customers: a record read again with its ETag answers 304",
      ...[manager, viewer, auditor].flatMap((name) => [
        `customers: as ${name}, the list answers as the app decides`,
        `customers: as ${name}, a create answers as the app decides`,
        `customers: as ${name}, update on each sampled row answers as the app decides`,
      ]),
    ])
    expect(await runContract(cases)).toEqual(cases.map((each) => ({ name: each.name })))
  })

  test("never sends a remove, and each case keeps its own problems when the cases run at once", async () => {
    const { app, fetch } = backend()
    const verbs: string[] = []
    const tampered = async (request: Request) => {
      verbs.push(request.method)
      const answer = await fetch(request)
      if (request.method !== HttpMethod.get || new URL(request.url).pathname !== "/api/customers") return answer
      const body: unknown = await answer.json()
      if (!isRecord(body) || !Array.isArray(body.items)) throw new Error("The list isn't a page.")
      return Response.json({ ...body, items: body.items.map(() => ({ name: 7 })) }, answer)
    }
    const cases = backendContract(app, { fetch: tampered, actors })
    const failures = await Promise.all(
      cases.map((each) =>
        each.run().then(
          () => "",
          (error: unknown) => (error instanceof Error ? error.message : String(error)),
        ),
      ),
    )
    expect(verbs).not.toContain(HttpMethod.delete)
    const create = cases.findIndex(
      (each) => each.name === "customers: a create the schema refuses answers 422 by field",
    )
    expect(failures[create]).not.toMatch(/GET \/api\/customers/u)
  })

  test("a backend that lets through a write the app refuses fails its cases, with why", async () => {
    const { app, fetch } = backend({ lenient: true })
    const results = await runContract(backendContract(app, { fetch, actors }))
    const failed = results.filter((result) => result.problem !== undefined)
    expect(failed.map((result) => result.name)).toContain("customers: as viewer, a create answers as the app decides")
    expect(
      failed.find((result) => result.name === "customers: as viewer, a create answers as the app decides"),
    ).toMatchObject({
      problem: expect.stringContaining("customers.create as viewer") as unknown,
    })
    expect(failed[0]?.problem).toContain("the backend let it through")
  })

  test("a 403 on a row whose own `can` refuses must carry the row's reason", async () => {
    const { app, fetch } = backend({ reason: "Not now." })
    const results = await runContract(backendContract(app, { fetch, actors: { [manager]: actors[manager]! } }))
    const update = results.find((result) => result.name.includes("update on each sampled row"))
    expect(update?.problem).toMatch(
      /the row says "A blocked customer is read-only\.", the backend's 403 says "Not now\."/u,
    )
  })

  test("an answer the OpenAPI document refuses fails the case that asked", async () => {
    const { app, fetch } = backend()
    const tampered = async (request: Request) => {
      const answer = await fetch(request)
      if (request.method !== HttpMethod.get || new URL(request.url).pathname !== "/api/customers") return answer
      const body: unknown = await answer.json()
      if (!isRecord(body) || !Array.isArray(body.items)) throw new Error("The list isn't a page.")
      const items: readonly unknown[] = body.items
      const [first, ...rest] = items
      return Response.json({ ...body, items: [{ ...(isRecord(first) ? first : {}), name: 7 }, ...rest] }, answer)
    }
    const [first] = await runContract(backendContract(app, { fetch: tampered, actors }))
    expect(first?.problem).toMatch(
      /GET \/api\/customers answered a body where \$\.items\[0\]\.name is number, not string/u,
    )
  })

  test("a replayed idempotency key answers the same record and writes once, and a backend that writes twice fails", async () => {
    const { fetch } = backend()
    const customers = defineResource<Customer>()("customers", {
      one: "Customer",
      other: "Customers",
      schema: customer,
      service: restService<Customer, number>("/api/customers"),
      title: (row) => row.name,
      fields: customerFields,
      idempotency: { create: Idempotency.key },
    })
    const app = defineApp({ resources: [customers] })
    const created = { name: "Ada", email: "ada@example.com", countryId: 34, status: CustomerStatus.active }
    const seen = new Map<string, Response>()
    const remembering = async (request: Request) => {
      const key = request.headers.get("idempotency-key")
      const known = key === null ? undefined : seen.get(key)
      if (known !== undefined) return known.clone()
      const answer = await fetch(request)
      if (key !== null) seen.set(key, answer.clone())
      return answer
    }
    const replay = "customers: a create replayed with its idempotency key answers the same record and writes once"
    const options = { actors: { [manager]: actors[manager]! }, creates: { customers: created } }
    const kept = await runContract(backendContract(app, { ...options, fetch: remembering }))
    expect(kept.find((result) => result.name === replay)).toEqual({ name: replay })
    const twice = await runContract(backendContract(app, { ...options, fetch }))
    expect(twice.find((result) => result.name === replay)?.problem).toMatch(/the replay created \d+ beside \d+/u)
  })

  test("a Spring service is read as Spring pages", async () => {
    const fixtures = backoffice()
    const rows = (
      await fixtures.customerService.list(
        { filter: {}, sort: [], size: 3, position: { page: 1 } },
        {
          signal: new AbortController().signal,
        },
      )
    ).items
    const answerFor = (request: Request) => {
      const { pathname } = new URL(request.url)
      if (request.method !== HttpMethod.get) return Response.json({ message: "No." }, { status: 405 })
      if (pathname === "/api/customers")
        return Response.json({ content: rows, totalElements: rows.length, number: 0, size: 20 })
      return Response.json(rows.find((row) => `/api/customers/${String(row.id)}` === pathname))
    }
    const fetch = (request: Request) => Promise.resolve(answerFor(request))
    const customers = defineResource<Customer>()("customers", {
      one: "Customer",
      other: "Customers",
      schema: customer,
      service: springService<Customer, number>("/api/customers"),
      title: (row) => row.name,
      fields: customerFields,
    })
    const results = await runContract(backendContract(defineApp({ resources: [customers] }), { fetch }))
    expect(results[0]).toEqual({ name: "customers: the list and one record answer rows the schema reads" })
  })
})
