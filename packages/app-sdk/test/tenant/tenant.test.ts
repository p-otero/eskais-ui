import { describe, expect, test, vi } from "vitest"

import {
  betterAuthSession,
  betterAuthTenants,
  claimTenants,
  createSession,
  definePermissions,
  defineJob,
  defineTenant,
  isTenantId,
  JobState,
  localViews,
  memoryPreferences,
  pinTenant,
  ResourceAction,
  restService,
  ServiceErrorKind,
  sessionPayload,
  sessionScope,
  tenantKey,
  TenantLanding,
  TenantLocation,
  tenantOf,
  TenantTransport,
  toServiceError,
  withTenant,
  type Session,
} from "../../src/index.ts"

type Claims = { tenants: { id: string; name: string; roles: string[] }[] }

const claims: Claims = {
  tenants: [
    { id: "acme", name: "Acme", roles: ["admin"] },
    { id: "globex", name: "Globex", roles: ["viewer"] },
  ],
}

const listed = [
  { id: "acme", name: "Acme" },
  { id: "globex", name: "Globex" },
  { id: "initech", name: "Initech" },
]

const signal = new AbortController().signal

function pathTenant(prefix?: string) {
  return defineTenant({
    location: { kind: TenantLocation.path, prefix },
    list: () => Promise.resolve(listed),
    canSwitch: (tenant) => tenant.id !== "initech" || { allowed: false, reason: "Initech is suspended." },
  })
}

describe("defineTenant: where the tenant lives", () => {
  test("a path location reads the segment after its prefix and writes paths in a tenant", () => {
    const tenant = pathTenant()
    expect(tenant.fromUrl("/t/acme/orders/7?tab=lines")).toBe("acme")
    expect(tenant.fromUrl("https://app.example.com/t/glo%20bex/")).toBe("glo bex")
    expect(tenant.fromUrl("/orders")).toBeUndefined()
    expect(tenant.within("/t/acme/orders/7?tab=lines")).toBe("/orders/7?tab=lines")
    expect(tenant.href("/orders/7", "globex")).toBe("/t/globex/orders/7")
    expect(tenant.href("/", "a/b")).toBe("/t/a%2Fb/")
    expect(pathTenant("").href("/orders", "acme")).toBe("/acme/orders")
    expect(pathTenant("/org/").fromUrl("/org/acme/x")).toBe("acme")
  })

  test("a segment that could climb out of the tenant is never a tenant", () => {
    const tenant = pathTenant()
    for (const path of ["/t/../admin", "/t/%2e%2e/x", "/t/a%2Fb/x", "/t/%E0%A4%A/x", "/t//x", "/t/a%00b/x"])
      expect(tenant.fromUrl(path), path).toBeUndefined()
    expect(isTenantId("acme")).toBe(true)
    for (const id of ["", ".", "..", "a/b", "a\\b", "a?b", "a#b", "a\u0000b", 7]) expect(isTenantId(id)).toBe(false)
  })

  test("a subdomain location reads the host's first label under its root, never a reserved one", () => {
    const tenant = defineTenant({
      location: { kind: TenantLocation.subdomain, root: "example.com" },
      list: () => Promise.resolve(listed),
    })
    expect(tenant.fromUrl("https://acme.example.com/orders")).toBe("acme")
    expect(tenant.fromUrl("https://ACME.example.com:8443/")).toBe("acme")
    expect(tenant.fromUrl("https://www.example.com/")).toBeUndefined()
    expect(tenant.fromUrl("https://a.b.example.com/")).toBeUndefined()
    expect(tenant.fromUrl("https://acme.example.org/")).toBeUndefined()
    expect(tenant.fromUrl("https://evilexample.com/")).toBeUndefined()
    expect(tenant.href("/orders", "globex", "http://acme.example.com:3000/x")).toBe(
      "http://globex.example.com:3000/orders",
    )
    expect(tenant.href("/orders", "globex")).toBe("https://globex.example.com/orders")
  })

  test("a session location reads only the session, else its cookie or header on the server", () => {
    const tenant = defineTenant({
      location: { kind: TenantLocation.session, cookie: "tenant", header: "x-tenant" },
      list: () => Promise.resolve(listed),
    })
    expect(tenant.fromUrl("/t/acme/orders")).toBeUndefined()
    expect(tenant.href("/orders", "acme")).toBe("/orders")
    expect(tenant.fromRequest({ url: "https://app/x", headers: new Headers({ cookie: "a=1; tenant=globex" }) })).toBe(
      "globex",
    )
    expect(tenant.fromRequest({ url: "https://app/x", headers: new Headers({ "x-tenant": "acme" }) })).toBe("acme")
    expect(tenant.fromRequest({ url: "https://app/x", headers: new Headers({ cookie: "tenant=.." }) })).toBeUndefined()
  })

  test("a switch lands on the tenant's home, or the same page without what names the other tenant's rows", () => {
    expect(pathTenant().landing("/t/acme/orders/7?tab=lines#x", "globex")).toBe("/t/globex/")
    const same = defineTenant({
      location: { kind: TenantLocation.path },
      landing: TenantLanding.samePage,
      list: () => Promise.resolve(listed),
    })
    expect(same.landing("/t/acme/orders?status=open#top", "globex")).toBe("/t/globex/orders")
    const home = defineTenant({
      location: { kind: TenantLocation.path },
      home: "/dashboard",
      list: () => Promise.resolve([]),
    })
    expect(home.landing("/t/acme/orders", "globex")).toBe("/t/globex/dashboard")
  })

  test("safeNextPath keeps a sign-in's next path off other origins and out of tenants the person isn't in", () => {
    const tenant = pathTenant()
    expect(tenant.safeNextPath("/t/acme/orders?x=1", { active: "acme" })).toBe("/t/acme/orders?x=1")
    expect(tenant.safeNextPath("/t/globex/orders", { active: "acme" })).toBe("/t/acme/")
    expect(tenant.safeNextPath("/t/globex/orders", { active: "acme", allowed: (id) => id === "globex" })).toBe(
      "/t/globex/orders",
    )
    expect(tenant.safeNextPath("//evil.example/t/acme", { active: "acme" })).toBe("/t/acme/")
    expect(tenant.safeNextPath("https://evil.example", { active: undefined })).toBe("/")
    expect(tenant.safeNextPath("/account", { active: "acme" })).toBe("/account")
  })
})

describe("defineTenant: switching, creating, membership", () => {
  const session = createSession({ user: { id: "u1" }, tenant: "acme" })

  test("checkSwitch refuses an unknown tenant, one canSwitch refuses, and any while the list loads", () => {
    const tenant = pathTenant()
    expect(tenant.checkSwitch("globex", { session, tenants: listed })).toBe(true)
    expect(tenant.checkSwitch("Globex", { session, tenants: listed })).toBe(true)
    expect(tenant.checkSwitch("acme", { session, tenants: listed })).toBe(true)
    expect(tenant.checkSwitch("umbrella", { session, tenants: listed })).toEqual({
      allowed: false,
      reason: "no workspace is named umbrella",
    })
    expect(tenant.checkSwitch("initech", { session, tenants: listed })).toEqual({
      allowed: false,
      reason: "Initech is suspended.",
    })
    expect(tenant.checkSwitch("globex", { session, tenants: undefined })).toEqual({
      allowed: false,
      reason: "Loading workspaces…",
    })
  })

  test("checkCreate refuses without create, or when canCreate does", () => {
    expect(pathTenant().checkCreate({ session })).toEqual({
      allowed: false,
      reason: "this app doesn't create workspaces",
    })
    const tenant = defineTenant({
      location: { kind: TenantLocation.session },
      list: () => Promise.resolve(listed),
      create: (input) => Promise.resolve({ id: "new", name: input.name }),
      canCreate: (who) => who?.tenant === "acme",
    })
    expect(tenant.checkCreate({ session })).toBe(true)
    expect(tenant.checkCreate({ session: withTenant(session, "globex") })).toEqual({
      allowed: false,
      reason: "you can't create a workspace",
    })
  })

  test("membership asks member, else the list, and never accepts an id that can't be one", async () => {
    const list = vi.fn(() => Promise.resolve(listed))
    const tenant = defineTenant({ location: { kind: TenantLocation.path }, list })
    expect(await tenant.isMember("globex", { session })).toBe(true)
    expect(await tenant.isMember("umbrella", { session })).toBe(false)
    expect(await tenant.isMember("..", { session })).toBe(false)
    expect(list).toHaveBeenCalledTimes(2)
    const byClaims = defineTenant({ location: { kind: TenantLocation.path }, list, member: (id) => id === "acme" })
    expect(await byClaims.isMember("globex", { session })).toBe(false)
    expect(list).toHaveBeenCalledTimes(2)
  })
})

describe("the session's tenant", () => {
  test("tenant scopes the cache, and the deprecated organization still does", () => {
    const user = { id: "u1" }
    expect(sessionScope(createSession({ user, tenant: "acme" }))).toEqual(["acme", "u1"])
    expect(sessionScope(createSession({ user, organization: "acme" }))).toEqual(["acme", "u1"])
    expect(createSession({ user, organization: "acme" }).tenant).toBe("acme")
    expect(createSession({ user, tenant: "acme" }).organization).toBe("acme")
    expect(tenantOf(undefined)).toBeUndefined()
  })

  test("better-auth's active organization is the tenant", () => {
    const session = betterAuthSession({ user: { id: "u1" }, session: { activeOrganizationId: "acme" } })
    expect(session.tenant).toBe("acme")
    expect(sessionScope(session)).toEqual(["acme", "u1"])
  })

  test("withTenant and pinTenant view a session in a tenant, keeping its claims and answers", () => {
    let active = "acme"
    const live: Session & { claims: Claims } = {
      user: { id: "u1" },
      claims,
      get tenant() {
        return active
      },
      can: () => true,
    }
    const pinned = pinTenant(live)
    const moved = withTenant(live, "globex")
    active = "initech"
    expect(pinned.tenant).toBe("acme")
    expect(moved.tenant).toBe("globex")
    expect(moved.claims).toBe(claims)
    expect(live.tenant).toBe("initech")
    expect(withTenant(live, "initech")).toBe(live)
  })

  test("tenantKey keeps each tenant's stored values apart", () => {
    expect(tenantKey("draft", { tenant: "acme" })).toBe("draft@acme")
    expect(tenantKey("draft", { tenant: "a b" })).toBe("draft@a%20b")
    expect(tenantKey("draft", undefined)).toBe("draft")
  })
})

describe("definePermissions per tenant", () => {
  const permissions = definePermissions({
    operations: { read: "read", manage: "manage" },
    uses: { [ResourceAction.list]: "read", [ResourceAction.remove]: "manage" },
    roles: (given: Claims, tenant) => given.tenants.find((entry) => entry.id === tenant)?.roles,
    rules: {
      roles: { admin: { read: true, manage: true }, viewer: { read: true } },
      resources: { orders: { manage: (context) => context.tenant !== "globex" || false } },
    },
  })

  test("roles follow the active tenant, and rules see it", () => {
    const acme = permissions.session({ user: { id: "u1" }, claims, tenant: "acme" })
    const globex = permissions.session({ user: { id: "u1" }, claims, tenant: "globex" })
    const none = permissions.session({ user: { id: "u1" }, claims })
    expect(acme.can(ResourceAction.remove, { resource: "orders" })).toBe(true)
    expect(globex.can(ResourceAction.list, { resource: "orders" })).toBe(true)
    expect(globex.can(ResourceAction.remove, { resource: "orders" })).toBe(false)
    expect(none.can(ResourceAction.list, { resource: "orders" })).toBe(false)
    expect(permissions.for(claims, undefined, "acme").can(ResourceAction.remove, { resource: "orders" })).toBe(true)
    expect(permissions.check("manage", { claims, tenant: "globex", resource: "invoices" })).toEqual({
      allowed: false,
      reason: "",
    })
  })

  test("the payload carries the tenant to the browser", () => {
    const payload = sessionPayload(permissions.session({ user: { id: "u1" }, claims, tenant: "acme" }))
    expect(payload).toEqual({ user: { id: "u1" }, claims, tenant: "acme", organization: "acme" })
    expect(permissions.session(payload!).tenant).toBe("acme")
  })
})

describe("services send the tenant", () => {
  const session = createSession({ user: { id: "u1" }, tenant: "acme" })
  const calls: { url: string; headers: Headers }[] = []
  const fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), headers: new Headers(init?.headers) })
    return Promise.resolve(Response.json([{ id: 1 }]))
  }

  test("as a header, the X-Tenant-Id one by default", async () => {
    calls.length = 0
    const tenant = pathTenant()
    await restService("/api/orders", { fetch, tenant }).list(
      { filter: {}, sort: [], size: 10, position: { page: 1 } },
      { signal, session },
    )
    expect(calls[0]!.headers.get("x-tenant-id")).toBe("acme")
    const named = defineTenant({
      location: { kind: TenantLocation.session },
      send: { transport: TenantTransport.header, name: "Tenant" },
      list: () => Promise.resolve([]),
    })
    await restService("/api/orders", { fetch, tenant: named }).get("1", { signal, session })
    expect(calls[1]!.headers.get("tenant")).toBe("acme")
    expect(calls[1]!.url).toBe("/api/orders/1")
  })

  test("in the base's and paths' {tenant} placeholder, encoded as one segment", async () => {
    calls.length = 0
    const tenant = defineTenant({
      location: { kind: TenantLocation.path },
      send: { transport: TenantTransport.path },
      list: () => Promise.resolve([]),
    })
    const service = restService("/api/t/{tenant}/projects/{projectId}/tasks", {
      fetch,
      tenant,
      paths: { get: "/api/t/{tenant}/tasks/{id}" },
    })
    await service.list({ filter: { projectId: 7 }, sort: [], size: 10, position: { page: 1 } }, { signal, session })
    await service.get("3", { signal, session: withTenant(session, "a b") })
    expect(calls.map((call) => call.url)).toEqual([
      "/api/t/acme/projects/7/tasks?size=10&page=1",
      "/api/t/a%20b/tasks/3",
    ])
  })

  test("as a query parameter", async () => {
    calls.length = 0
    const tenant = defineTenant({
      location: { kind: TenantLocation.path },
      send: { transport: TenantTransport.query, name: "org" },
      list: () => Promise.resolve([]),
    })
    await restService("/api/orders", { fetch, tenant }).get("1", { signal, session })
    expect(calls[0]!.url).toBe("/api/orders/1?org=acme")
  })

  test("a request without an active tenant fails as forbidden before it leaves", async () => {
    calls.length = 0
    const error = await restService("/api/orders", { fetch, tenant: pathTenant() })
      .get("1", { signal, session: createSession({ user: { id: "u1" } }) })
      .catch(toServiceError)
    expect(error).toMatchObject({ kind: ServiceErrorKind.forbidden, message: "No workspace is active." })
    expect(calls).toEqual([])
  })
})

describe("adapters", () => {
  test("better-auth's organization plugin lists, switches and creates tenants", async () => {
    const organization = {
      list: vi.fn(() =>
        Promise.resolve({
          data: [
            { id: "acme", name: "Acme", logo: "/acme.png" },
            { id: "globex", name: "Globex", logo: null },
          ],
        }),
      ),
      setActive: vi.fn(() => Promise.resolve({ data: {} })),
      create: vi.fn((input: { name: string; slug: string }) =>
        Promise.resolve({ data: { id: "n1", name: input.name } }),
      ),
    }
    const options = betterAuthTenants(organization)
    expect(await options.list({ signal })).toEqual([
      { id: "acme", name: "Acme", logo: "/acme.png" },
      { id: "globex", name: "Globex" },
    ])
    await options.switch("globex", { signal })
    expect(organization.setActive).toHaveBeenCalledWith({ organizationId: "globex" })
    expect(await options.create?.({ name: "Ñu Corp" }, { signal })).toEqual({ id: "n1", name: "Ñu Corp" })
    expect(organization.create).toHaveBeenCalledWith({ name: "Ñu Corp", slug: "nu-corp" })
    const failing = betterAuthTenants({
      ...organization,
      setActive: () => Promise.resolve({ data: null, error: { message: "Not a member" } }),
    })
    await expect(failing.switch("x", { signal })).rejects.toMatchObject({ error: { message: "Not a member" } })
  })

  test("a JWT's claims list the tenants and answer membership without a request", async () => {
    const options = claimTenants((given: Claims) => given.tenants)
    const permissions = definePermissions({ operations: { read: "read" }, uses: {} })
    const session = permissions.session({ user: { id: "u1" }, claims, tenant: "acme" })
    expect((await options.list({ signal, session })).map((tenant) => tenant.id)).toEqual(["acme", "globex"])
    expect(await options.member("globex", { session })).toBe(true)
    expect(await options.member("initech", { session })).toBe(false)
    expect(await options.member("acme", { session: createSession({ user: null }) })).toBe(false)
  })
})

describe("what outlives a switch stays in its tenant", () => {
  test("local saved views are kept per tenant", async () => {
    const views = localViews(memoryPreferences())
    const acme = { signal, session: createSession({ user: { id: "u1" }, tenant: "acme" }) }
    const globex = { signal, session: createSession({ user: { id: "u1" }, tenant: "globex" }) }
    await views.save({ id: "v1", label: "Open", resource: "orders", state: {} }, acme)
    expect(await views.list("orders", acme)).toHaveLength(1)
    expect(await views.list("orders", globex)).toEqual([])
    await views.remove("v1", acme)
    expect(await views.list("orders", acme)).toEqual([])
  })

  test("a job's runs resume, show and cancel only in the tenant that started them", async () => {
    const store = memoryPreferences()
    const status = vi.fn((_id: string, context: { session?: Session | undefined }) =>
      Promise.resolve({ state: JobState.running, message: context.session?.tenant }),
    )
    const options = {
      id: "export",
      start: () => Promise.resolve("r1"),
      status,
      cancel: () => Promise.resolve(),
      store,
      poll: { interval: 10_000 },
    }
    const acme = createSession({ user: { id: "u1" }, tenant: "acme" })
    const globex = createSession({ user: { id: "u1" }, tenant: "globex" })
    const run = await defineJob(options).start(undefined, { session: acme })
    expect(run.tenant).toBe("acme")
    expect(await store.get("export")).toEqual([expect.objectContaining({ id: "r1", tenant: "acme" })])

    const reloaded = defineJob(options)
    reloaded.resume({ session: globex })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(reloaded.runs()).toEqual([])
    reloaded.resume({ session: acme })
    await vi.waitFor(() => expect(reloaded.runs()).toHaveLength(1))
    expect(reloaded.runs()[0]!.tenant).toBe("acme")
    await expect(reloaded.cancel(reloaded.runs()[0]!.key, { session: globex })).rejects.toThrow(
      "cancel isn't available: it belongs to another organisation.",
    )
    await vi.waitFor(() => expect(status).toHaveBeenCalled())
    expect(status.mock.calls.every(([, context]) => context.session?.tenant === "acme")).toBe(true)
    await reloaded.cancel(reloaded.runs()[0]!.key, { session: acme })
    expect(reloaded.runs()[0]!.status).toBe(JobState.cancelled)
  })
})
