import { describe, expect, test } from "vitest"
import { z } from "zod"

import { actAs } from "../../src/session/actor.ts"
import {
  AgentAccess,
  Column,
  ColumnKind,
  createSession,
  data,
  datetimeField,
  defineResource,
  FieldKind,
  FilterKind,
  FormStage,
  HttpMethod,
  memoryService,
  ResourceAction,
  restService,
  ServiceErrorKind,
  SortDirection,
  textField,
} from "../../src/index.ts"
import { ScreenKind } from "../../src/index.ts"
import { VersionRead, VersionSend } from "../../src/core/constants.ts"
import { customerFields } from "../customer-fields.ts"
import { backoffice, customer, CustomerStatus, signal, type Customer } from "../fixtures.ts"
import { allowed, denied } from "../decisions.ts"

describe("defineResource", () => {
  test("its fields are its columns, its form and its filters, each in its order", () => {
    const { customers } = backoffice()
    expect(customers.columns().map((column) => [column.key, column.kind, column.label])).toEqual([
      ["name", ColumnKind.text, "Nombre"],
      ["email", ColumnKind.text, "Email"],
      ["status", ColumnKind.status, "Status"],
    ])
    expect(customers.columns()[0]?.sortField).toBe("name")
    const fields = customers.formFields(FormStage.create)
    expect(fields.map((field) => [field.key, field.kind, field.required])).toEqual([
      ["name", FieldKind.text, true],
      ["email", FieldKind.email, true],
      ["countryId", FieldKind.resource, true],
      ["status", FieldKind.radio, true],
      ["notes", FieldKind.textarea, false],
    ])
    expect(customers.filters()).toMatchObject([
      { key: "countryId", kind: FilterKind.resource },
      {
        key: "status",
        kind: FilterKind.select,
        options: [{ value: CustomerStatus.active }, { value: CustomerStatus.blocked }],
      },
    ])
  })

  test("an optional column starts hidden, and a read-only field is in no form", () => {
    const plain = defineResource<Customer>()("plain", {
      one: "Cliente",
      other: "Clientes",
      schema: customer,
      service: memoryService(customer, { count: 1 }),
      title: (row) => row.name,
      fields: { ...customerFields, createdAt: datetimeField({ readOnly: true, column: Column.optional }) },
      audit: { createdAt: "createdAt" },
    })
    const columns = plain.columns()
    expect(columns.map((column) => column.key)).toEqual([
      "name",
      "email",
      "countryId",
      "status",
      "notes",
      "createdAt",
      "updatedAt",
    ])
    expect(columns.find((column) => column.key === "createdAt")).toMatchObject({
      hidden: true,
      kind: ColumnKind.datetime,
    })
    expect(plain.formFields(FormStage.edit).map((field) => field.key)).not.toContain("createdAt")
  })

  test("names rows and resources, and builds and reads its paths", () => {
    const { customers } = backoffice()
    expect(customers.label()).toBe("Cliente")
    expect(customers.label(3)).toBe("Clientes")
    expect(customers.paths.list()).toBe("/customers")
    expect(customers.paths.create()).toBe("/customers/new")
    expect(customers.paths.detail(7)).toBe("/customers/7")
    expect(customers.paths.edit(7)).toBe("/customers/7/edit")
    expect(customers.match("/customers")).toEqual({ screen: ScreenKind.list })
    expect(customers.match("/customers/new")).toEqual({ screen: ScreenKind.create })
    expect(customers.match("/customers/7")).toEqual({ screen: ScreenKind.detail, id: "7" })
    expect(customers.match("/customers/7/edit")).toEqual({ screen: ScreenKind.edit, id: "7" })
    expect(customers.match("/orders/7")).toBeUndefined()
    expect(customers.parseId("7")).toBe(7)
  })

  test("an id is decoded once, by match: parseId keeps a % as it is", () => {
    const tagged = defineResource<{ id: string; name: string }>()("tags", {
      one: "Tag",
      other: "Tags",
      service: memoryService<{ id: string; name: string }, string>(
        customer.pick({ name: true }).extend({ id: z.string() }),
        {
          rows: [],
        },
      ),
      title: (row) => row.name,
      fields: {
        id: data(z.string()),
        name: textField(),
      },
    })
    for (const id of ["50%off", "a%20b", "%252E%252E"]) {
      const found = tagged.match(tagged.paths.detail(id))
      expect(tagged.parseId(found?.id ?? "")).toBe(id)
    }
  })

  test("custom route segments", () => {
    const clientes = defineResource<Customer>()("customers", {
      one: "Cliente",
      other: "Clientes",
      schema: customer,
      service: memoryService(customer, { count: 1 }),
      title: (row) => row.name,
      fields: customerFields,
      routes: { base: "clientes", create: "nuevo", edit: "editar" },
    })
    expect(clientes.paths.create()).toBe("/clientes/nuevo")
    expect(clientes.paths.edit(3)).toBe("/clientes/3/editar")
    expect(clientes.match("/clientes/3/editar")).toEqual({ screen: ScreenKind.edit, id: "3" })
  })

  test("combines its own can with an agent's grant, keeping the reason", () => {
    const { customers, countries } = backoffice()
    const row: Customer = {
      id: 1,
      name: "Acme",
      email: "a@acme.test",
      countryId: 34,
      status: CustomerStatus.active,
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
    }
    expect(customers.check(ResourceAction.remove, row)).toEqual(denied("Bloquéalo antes de borrarlo."))
    expect(customers.check(ResourceAction.update, row)).toEqual(allowed)
    const session = actAs(createSession({ user: null }), { id: "bot" }, { permissions: AgentAccess.readOnly })
    expect(customers.check(ResourceAction.update, row, { session })).toEqual(denied())
    expect(customers.check(ResourceAction.get, row, { session })).toEqual(allowed)
    expect(countries.check(ResourceAction.create, undefined, { notAllowed: "No tienes permiso" })).toEqual(
      denied("No tienes permiso"),
    )
    expect(customers.sourceFor({ session })).toBe(customers.sourceFor({ session }))
    expect(customers.sourceFor().key).toEqual(customers.queryKey)
    expect(customers.check(ResourceAction.restore)).toEqual(denied())
  })

  test("its source sends the filter's q as the search text", async () => {
    const { customers, customerService } = backoffice()
    const target = customerService.rows()[5]!
    const page = await customers.source.fetchPage(
      { filter: { q: target.email }, sort: [], size: 10, position: { page: 1 } },
      { signal: signal() },
    )
    expect(page.items.map((row) => customers.source.getId(row))).toEqual([String(target.id)])
    expect(customers.source.key).toEqual(["app-sdk", "customers"])
  })

  test("a REST resource reads, writes, and maps errors", async () => {
    const calls: { url: string; init: RequestInit | undefined }[] = []
    const fetcher: typeof fetch = (input, init) => Promise.resolve(respond(input, init))
    function respond(input: Parameters<typeof fetch>[0], init: RequestInit | undefined) {
      calls.push({ url: String(input), init })
      if (init?.method === HttpMethod.post)
        return new Response(JSON.stringify({ title: "Invalid", errors: [{ field: "email", defaultMessage: "bad" }] }), {
          status: 400,
        })
      if (String(input).includes("/7"))
        return new Response(JSON.stringify({ id: 7, name: "Siete" }), { headers: { etag: '"v3"' } })
      return new Response(JSON.stringify({ items: [{ id: 1 }], total: 1 }))
    }
    const service = restService<{ id: number; name?: string }, number>("/api/customers", {
      fetch: fetcher,
      version: { read: VersionRead.etag, send: VersionSend.ifMatch },
    })
    const page = await service.list(
      {
        filter: { status: ["a", "b"] },
        search: "acme",
        sort: [{ field: "name", direction: SortDirection.desc }],
        size: 20,
        position: { page: 2 },
      },
      { signal: signal() },
    )
    expect(page.total).toBe(1)
    expect(calls[0]?.url).toBe("/api/customers?status=a&status=b&q=acme&sort=name%2Cdesc&size=20&page=2")
    const row = await service.get(7, { signal: signal() })
    expect(service.versionOf?.(row)).toBe('"v3"')
    expect(service.versionOf?.({ ...row })).toBe('"v3"')
    await service.update(7, { name: "Ocho" }, { signal: signal(), version: '"v3"' })
    expect(new Headers(calls.at(-1)?.init?.headers).get("if-match")).toBe('"v3"')
    await expect(service.create({ name: "x" }, { signal: signal() })).rejects.toMatchObject({
      kind: ServiceErrorKind.validation,
      fields: [{ path: "email", message: "bad" }],
    })
  })
})
