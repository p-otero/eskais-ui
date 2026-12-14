import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

import { afterEach, describe, expect, test } from "vitest"
import { z } from "zod"

import { main } from "../../src/cli/cli.ts"
import {
  defineAction,
  defineResource,
  memoryService,
  readOnlyService,
  ResourceAction,
  restService,
} from "../../src/index.ts"
import { openApiDocument, OpenApiParameterIn } from "../../src/openapi/index.ts"
import { app, block, customers, plans } from "../fixtures/apps/contract/app.ts"
import { operationNamed, operationsOf, paramsOf, refsOf, resolveRef } from "./document-reader.ts"

const info = { title: "Shop", version: "2.0.0" }
const document = openApiDocument(app, {
  info,
  servers: [{ url: "https://app.example.com" }],
})

const tenantOf = (id: string) => paramsOf(operationNamed(document, id)).filter((param) => /tenant/iu.test(param.name))

describe("openApiDocument", () => {
  test("describes the fixture app as reviewed", async () => {
    await expect(`${JSON.stringify(document, null, 2)}\n`).toMatchFileSnapshot("./shop.openapi.json")
    expect(openApiDocument(app, { info, servers: document.servers })).toEqual(document)
  })

  test("is a valid document: every $ref resolves and every component is used", () => {
    const refs = refsOf(document)
    expect(refs.length).toBeGreaterThan(50)
    for (const ref of refs) expect(resolveRef(document, ref), ref).toBeDefined()
    for (const name of Object.keys(document.components.schemas)) expect(refs).toContain(`#/components/schemas/${name}`)
  })

  test("each operation has its own id, its path params declared once, and an answer for errors", () => {
    const described = operationsOf(document)
    const ids = described.map(({ operation }) => operation.operationId)
    expect(new Set(ids).size).toBe(ids.length)
    for (const one of described) {
      const params = paramsOf(one)
      const inPath = params.filter((param) => param.in === OpenApiParameterIn.path)
      expect(inPath.map((param) => param.name)).toEqual(
        [...one.path.matchAll(/\{([^}]+)\}/gu)].map((match) => match[1]),
      )
      expect(inPath.every((param) => param.required === true)).toBe(true)
      expect(new Set(params.map((param) => `${param.in} ${param.name}`)).size, one.path).toBe(params.length)
      for (const param of params) expect(Number("schema" in param) + Number("content" in param), param.name).toBe(1)
      expect(Object.keys(one.operation.responses)).toContain("default")
      expect(Object.keys(one.operation.responses).some((status) => status.startsWith("2"))).toBe(true)
    }
  })

  test("an action's request is at its own endpoint, not under the server's actions", () => {
    const at = (path: string) => document.paths[path]
    expect(at("/api/customers/{id}/activate")?.post).toMatchObject({
      operationId: "customers_activate",
      "x-permission": { use: "customers.activate", resource: "customers" },
    })
    expect(at("/api/customers/{id}/activate")?.post?.requestBody).toBeUndefined()
    expect(at("/api/customers/{id}/plans/{planId}")?.put?.responses["200"]).toEqual(
      operationNamed(document, "customers_update").operation.responses["200"],
    )
    const served = Object.keys(document.paths).filter((path) => path.startsWith("/api/actions/"))
    expect(served).toEqual(["/api/actions/customers.block"])
    const body = at("/api/customers/{id}/status")?.post?.requestBody
    expect(JSON.stringify(body)).toContain("customers_reopen.body")
    expect(JSON.stringify(body)).toContain("customers_suspend.body")
    expect(at("/api/customers/{id}/status")?.post?.["x-permission"]).toEqual({
      use: ["customers.reopen", "customers.suspend"],
      resource: "customers",
    })
  })

  test("a resource with no REST service gets the default paths, a scoped one under its parent", () => {
    const task = z.object({ id: z.number(), projectId: z.number(), title: z.string() })
    const projects = defineResource<{ id: number; name: string }>()({
      key: "projects",
      schema: z.object({ id: z.number(), name: z.string() }),
      service: memoryService(z.object({ id: z.number(), name: z.string() }), { rows: [] }),
      title: (row) => row.name,
    })
    const tasks = defineResource<z.infer<typeof task>>()({
      key: "tasks",
      schema: task,
      service: memoryService(task, { rows: [] }),
      title: (row) => row.title,
      scope: { parent: () => projects, key: "projectId" },
    })
    expect(Object.keys(openApiDocument({ resources: [projects, tasks] }).paths)).toEqual([
      "/api/projects",
      "/api/projects/{id}",
      "/api/projects/{projectId}/tasks",
      "/api/projects/{projectId}/tasks/{id}",
    ])
    const clash = defineAction({ id: "projects.list", run: () => Promise.resolve() })
    expect(() => openApiDocument({ resources: [projects], actions: [clash] })).toThrow(TypeError)
  })

  test("a read-only service has no writes, and another origin is the path's server", () => {
    const row = z.object({ id: z.string(), name: z.string() })
    const rates = defineResource<z.infer<typeof row>>()({
      key: "rates",
      schema: row,
      service: readOnlyService(
        restService<z.infer<typeof row>>("https://rates.example.com/v1/rates", { errorFormat: "rest" }),
      ),
      title: (one) => one.name,
    })
    const described = openApiDocument({ resources: [rates] })
    expect(operationsOf(described).map(({ method, path }) => `${method} ${path}`)).toEqual([
      "get /v1/rates",
      "get /v1/rates/{id}",
    ])
    expect(described.paths["/v1/rates"]?.servers).toEqual([{ url: "https://rates.example.com" }])
    expect(described.components.responses.Problem).toHaveProperty(["content", "application/json"])
  })

  test("the body comes from the schemas, and an update's keys are optional unless it replaces", () => {
    const { schemas } = document.components
    expect(schemas["customers.create"]).toHaveProperty("required")
    expect(schemas["customers.update"]).not.toHaveProperty("required")
    expect(schemas["products.update"]).toHaveProperty("required")
    expect(schemas["customers_block.input"]).toMatchObject({ properties: { note: { minLength: 3 } } })
    expect(operationNamed(document, "customers_list").operation.responses["200"]).toHaveProperty([
      "content",
      "text/csv",
    ])
  })

  test("says what each call asks permission for, in the words the app asks the session with", () => {
    const asked: Record<string, unknown> = {}
    for (const { operation } of operationsOf(document)) asked[operation.operationId] = operation["x-permission"]
    expect(asked).toMatchObject({
      customers_list: { use: ResourceAction.list, resource: "customers" },
      customers_delete: { use: ResourceAction.remove, resource: "customers" },
      customers_history: { use: ResourceAction.history, resource: "customers" },
      customers_block: { use: "customers.block", resource: "customers" },
    })
    const resourceKeys = app.resources.map((resource) => resource.key)
    const unstated = operationsOf(document)
      .map(({ operation }) => operation)
      .filter((operation) => operation.tags?.some((tag) => resourceKeys.includes(tag)) === true)
      .filter((operation) => operation["x-permission"] === undefined && !operation.operationId.includes("message"))
    expect(unstated.map((operation) => operation.operationId)).toEqual([])
  })

  test("states who is checked and when: permissions, rows behind a figure, tenants, approvals and the log", () => {
    const { description } = document.info
    for (const rule of [
      "The backend decides from the signed-in session",
      "every aggregate",
      "A failure is a `Problem` with its own status",
      "one of another tenant is a 404",
      "whoever asked still has the permission",
      "an agent's grant still covers it",
      "the records still have the version they had",
      "isn't the one who asked unless",
      "An entry from the app is a claim",
    ])
      expect(description).toContain(rule)
    const own = openApiDocument({ resources: [plans] }, { info: { description: "The shop." } })
    expect(own.info.description).toMatch(/^The shop\.\n\n\*\*Every request is checked again/u)
    expect(own.info.description).not.toContain("**Tenants.**")
    expect(own.info.description).not.toContain("**Approvals.**")
  })

  test("every call a tenant scopes says which tenant it's for", () => {
    for (const id of [
      "approvals_list",
      "approvals_decide",
      "audit_append",
      "audit_list",
      "views_list",
      "views_save",
      "views_delete",
    ])
      expect(tenantOf(id), id).toEqual([expect.objectContaining({ in: "header", required: true })])
    expect(tenantOf("notifications_list")).toEqual([expect.objectContaining({ in: "header", required: false })])
    expect(tenantOf("tenants_list")).toEqual([])
  })

  test("endpoints are off until named, but for the app's actions and tenants", () => {
    const bare = { resources: [plans], actions: [block], tenant: app.tenant }
    const paths = Object.keys(openApiDocument(bare).paths)
    expect(paths).toContain("/api/actions/customers.block")
    expect(paths).toContain("/api/tenants")
    expect(paths.some((path) => path.startsWith("/api/approvals"))).toBe(false)
    const named = openApiDocument(bare, { endpoints: { approvals: "/v1/approvals/", actions: false, tenants: false } })
    expect(Object.keys(named.paths)).toEqual(["/api/plans", "/api/plans/{id}", "/v1/approvals", "/v1/approvals/{id}"])
    expect(operationNamed(named, "plans_create").operation.responses).toHaveProperty("202")
    expect(operationNamed(openApiDocument(bare), "plans_create").operation.responses).not.toHaveProperty("202")
  })

  test("resources every tenant shares, and one whose service sends none, ask for no tenant", () => {
    expect(tenantOf("plans_list")).toEqual([])
    expect(tenantOf("customers_list")).toEqual([expect.objectContaining({ in: "header", required: true })])
    expect(tenantOf("orders_list")).toEqual([expect.objectContaining({ in: "query", required: true })])
    expect(tenantOf("products_list")).toEqual([expect.objectContaining({ in: "path", required: true })])
    expect(customers.service.wire?.base).toBe("/api/customers")
  })
})

describe("app-sdk openapi", () => {
  const apps = resolve(import.meta.dirname, "..", "fixtures", "apps")
  const made: string[] = []
  afterEach(() => {
    for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
  })

  async function run(dir: string, ...args: string[]) {
    const lines: string[] = []
    const code = await main(["openapi", ...args], join(apps, dir), (line) => lines.push(line))
    return { code, output: lines.join("\n") }
  }

  test("prints the document of the app it finds", async () => {
    const { code, output } = await run(
      "contract",
      "--title",
      "Shop",
      "--version",
      "2.0.0",
      "--server",
      "https://app.example.com",
    )
    expect(code).toBe(0)
    expect(JSON.parse(output)).toEqual(JSON.parse(JSON.stringify(document)))
  })

  test("writes --out, adds --with and says what it left out", async () => {
    const dir = mkdtempSync(join(tmpdir(), "app-sdk-openapi-"))
    made.push(dir)
    const out = join(dir, "api", "openapi.json")
    const { code, output } = await run("clean", "--out", out, "--with", "views,approvals=/v1/approvals")
    expect(code).toBe(0)
    expect(output).toContain("from app.ts")
    expect(output).toContain("left out: audit, notifications, tenants, session")
    const written: unknown = JSON.parse(readFileSync(out, "utf8"))
    expect(written).toMatchObject({ openapi: "3.1.0", info: { title: "app", version: "1.0.0" } })
    expect(written).toHaveProperty(["paths", "/v1/approvals"])
    expect(written).toHaveProperty(["paths", "/api/views"])
  })

  test("refuses an endpoint it doesn't know and a project without an app", async () => {
    const unknown = await run("clean", "--with", "mail")
    expect(unknown.code).toBe(2)
    expect(unknown.output).toContain('"mail" is no endpoint')
    const missing = await run("", "--app", "none.ts")
    expect(missing.code).toBe(1)
    expect(missing.output).toContain("none.ts can't be imported")
  })
})
