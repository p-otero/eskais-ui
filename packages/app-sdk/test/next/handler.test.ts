import { describe, expect, test } from "vitest"

import en from "../../locales/en.json"
import es from "../../locales/es.json"
import {
  createSession,
  defineLocale,
  restService,
  ServiceErrorKind,
  TargetKind,
  type ResourceCan,
  type Session,
  type WritableService,
} from "../../src/index.ts"
import { isOneOf } from "../../src/entry/blocks.ts"
import { defineLocales } from "../../src/i18n/define-locales.ts"
import { problemResponse, queryOfSearch, resourceHandler } from "../../src/next/server/handler.ts"
import { backoffice, CustomerStatus, failure, signal, type Customer } from "../fixtures.ts"

const methods = ["GET", "POST", "PATCH", "PUT", "DELETE"] as const

// Spec: updating the fixture's customers needs `customers.update`: refused with `reason`, or the handler's sentence.
const guardingUpdates = (reason?: string): ResourceCan<Customer> => ({
  update: ({ has }) => has("customers.update") || (reason === undefined ? false : { allowed: false, reason }),
})

function wire(session?: Session, batch = false) {
  const fixtures = backoffice(session === undefined ? {} : { can: guardingUpdates("Solo lectura.") })
  const handler = resourceHandler(fixtures.customers, {
    service: fixtures.customerService,
    ...(session ? { session: () => session } : {}),
  })
  const client: WritableService<Customer, number> = restService<Customer, number>("/api/customers", {
    batch,
    fetch: async (input, init) => {
      const url = new URL(String(input), "http://app.test")
      const id = url.pathname.split("/").slice(3)
      const request = new Request(url, init)
      const method = init?.method ?? "GET"
      if (!isOneOf(methods, method)) throw new Error(`No ${method} handler.`)
      return handler[method](request, { params: Promise.resolve(id.length === 0 ? {} : { id }) })
    },
  })
  return { ...fixtures, handler, client }
}

describe("resourceHandler", () => {
  test("serves restService's batch, many ids in one request, and the include", async () => {
    const { client, customerService } = wire(undefined, true)
    const rows = await client.getMany!([1, 3, 5], { signal: signal() })
    expect(rows.map((row) => row.id).toSorted()).toEqual([1, 3, 5])
    const names = (await customerService.getMany!([1, 3, 5], { signal: signal() })).map((row) => row.name)
    expect(rows.map((row) => row.name).toSorted()).toEqual(names.toSorted())
    const query = queryOfSearch(wire().customers, new URLSearchParams("include=country,tags&page=1"), 50)
    expect(query.include).toEqual(["country", "tags"])
  })

  test("serves restService's list, read, create, update and remove", async () => {
    const { client, customerService } = wire()
    const page = await client.list(
      {
        filter: { status: CustomerStatus.blocked },
        search: undefined,
        sort: [{ field: "name", direction: "desc" }],
        size: 5,
        position: { page: 2 },
      },
      { signal: signal() },
    )
    const direct = await customerService.list(
      {
        filter: { status: CustomerStatus.blocked },
        sort: [{ field: "name", direction: "desc" }],
        size: 5,
        position: { page: 2 },
      },
      { signal: signal() },
    )
    expect(page).toMatchObject({ items: direct.items, total: direct.total, hasMore: direct.hasMore })
    expect((await client.get(3, { signal: signal() })).id).toBe(3)
    const created = await client.create(
      {
        name: "Nueva",
        email: "nueva@example.com",
        countryId: 34,
        status: CustomerStatus.blocked,
      },
      { signal: signal() },
    )
    expect(created.name).toBe("Nueva")
    expect((await client.update(created.id, { name: "Otra" }, { signal: signal() })).name).toBe("Otra")
    await client.remove({ kind: TargetKind.ids, ids: [created.id] }, { signal: signal() })
    expect((await failure(client.get(created.id, { signal: signal() }))).kind).toBe(ServiceErrorKind.notFound)
  })

  test("asks the resource's can with the request's session, and the refusal reaches the client", async () => {
    const viewer = createSession({ user: null })
    const { client, customerService } = wire(viewer)
    const active = (
      await customerService.list(
        { filter: { status: CustomerStatus.active }, sort: [], size: 1, position: { page: 1 } },
        { signal: signal() },
      )
    ).items[0]!
    const refused = await failure(client.update(active.id, { name: "x" }, { signal: signal() }))
    expect(refused).toMatchObject({ kind: ServiceErrorKind.forbidden, message: "Solo lectura.", status: 403 })
    const row = await failure(client.remove({ kind: TargetKind.ids, ids: [active.id] }, { signal: signal() }))
    expect(row).toMatchObject({ kind: ServiceErrorKind.forbidden, message: "Bloquéalo antes de borrarlo." })
  })

  test("errors go back as problems that restService reads into the same ServiceError", async () => {
    const response = problemResponse({
      kind: ServiceErrorKind.validation,
      message: "Revisa los campos.",
      retryable: false,
      fields: [{ path: "email", message: "No es un email.", code: "email" }],
    })
    expect(response.status).toBe(422)
    expect(response.headers.get("content-type")).toBe("application/problem+json")
    const { handler } = wire()
    const failing = resourceHandler(backoffice().customers, {
      service: {
        ...backoffice().customerService,
        get: () => Promise.reject(new Error("relation customers_secret does not exist")),
      },
    })
    const hidden = await failing.GET(new Request("http://app.test/api/customers/1"), {
      params: Promise.resolve({ id: ["1"] }),
    })
    expect(hidden.status).toBe(500)
    expect(await hidden.json()).toMatchObject({ detail: "Something went wrong." })
    const bad = await handler.POST(new Request("http://app.test/api/customers", { method: "POST", body: "{" }), {
      params: Promise.resolve({}),
    })
    expect(bad.status).toBe(422)
    const deep = await handler.GET(new Request("http://app.test/api/customers/1/x"), {
      params: Promise.resolve({ id: ["1", "x"] }),
    })
    expect(deep.status).toBe(404)
  })

  test("reads filters by their declared kind and bounds the page size", () => {
    const { customers } = backoffice()
    const query = queryOfSearch(
      customers,
      new URLSearchParams(
        "status=blocked&countryId=34&q=zen&sort=name,desc&sort=bad&size=5000&page=0&tenant=a&tenant=b",
      ),
    )
    expect(query).toEqual({
      filter: { status: "blocked", countryId: "34", tenant: ["a", "b"] },
      search: "zen",
      sort: [{ field: "name", direction: "desc" }],
      size: 100,
      position: { page: 1 },
    })
  })

  test("answers in the request's language, its cookie then Accept-Language, whatever runs at the same time", async () => {
    const locales = defineLocales({
      locales: [defineLocale("en", { base: en }), defineLocale("es", { base: es })],
      default: "en",
      persist: { cookie: "lang" },
    })
    const fixtures = backoffice({ can: guardingUpdates() })
    const viewer = createSession({ user: null })
    const options = { service: fixtures.customerService, session: () => viewer, locales }
    const handler = resourceHandler(fixtures.customers, options)
    const patch = async (headers: Record<string, string>) => {
      const request = new Request("http://app.test/api/customers/1", { method: "PATCH", body: "{}", headers })
      const response = await handler.PATCH(request, { params: Promise.resolve({ id: ["1"] }) })
      const body: unknown = await response.json()
      return body
    }
    expect(
      await Promise.all([
        patch({ "accept-language": "es-ES,es;q=0.9" }),
        patch({ "accept-language": "en" }),
        patch({ "accept-language": "en", cookie: "lang=es" }),
      ]),
    ).toMatchObject([
      { detail: es.handler.notAllowed },
      { detail: en.handler.notAllowed },
      { detail: es.handler.notAllowed },
    ])
    const deep = await handler.GET(
      new Request("http://app.test/api/customers/1/x", { headers: { "accept-language": "es" } }),
      { params: Promise.resolve({ id: ["1", "x"] }) },
    )
    expect(await deep.json()).toMatchObject({ detail: es.handler.noPath })
    const profiled = resourceHandler(fixtures.customers, { ...options, locale: () => Promise.resolve("es") })
    const refused = await profiled.DELETE(
      new Request("http://app.test/api/customers", { method: "DELETE", headers: { "accept-language": "en" } }),
      { params: Promise.resolve({}) },
    )
    expect(await refused.json()).toMatchObject({ detail: es.handler.removeById })
  })
})
