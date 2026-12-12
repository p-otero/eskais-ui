import { describe, expect, test } from "vitest"

import {
  AppActionRefusedError,
  createSession,
  defineTenant,
  defineView,
  defineViewSharing,
  HttpMethod,
  isSharedView,
  memoryViewStore,
  restViews,
  TenantLocation,
  ViewAudience,
  ViewUse,
  type SavedView,
  type Session,
} from "../../src/index.ts"
import { viewsHandler } from "../../src/next/server/index.ts"
import { backoffice, signal } from "../fixtures.ts"

type User = { id: string; roles: string[]; teams: string[] }

const person = (id: string, roles: string[] = [], teams: string[] = [], tenant = "acme", share = true): Session<User> =>
  createSession({
    user: { id, roles, teams },
    tenant,
    can: (use) => use !== ViewUse.share || share,
  })

const ana = person("ana", ["sales"], ["north"])
const luis = person("luis", ["sales"], ["south"])
const marta = person("marta", ["support"], ["north"])
const intern = person("ivo", ["sales"], [], "acme", false)

const sharing = defineViewSharing()

const view = (fields: Partial<SavedView<unknown>> = {}): SavedView<unknown> => ({
  id: "v1",
  label: "Big deals",
  resource: "customers",
  state: { search: "big" },
  owner: "ana",
  ...fields,
})

describe("defineViewSharing", () => {
  test("a view reaches its owner, and the role, team or tenant it's shared with", () => {
    expect(sharing.sees(view(), { session: ana })).toBe(true)
    expect(sharing.sees(view(), { session: luis })).toBe(false)
    expect(sharing.sees(view({ audience: [{ kind: ViewAudience.role, id: "sales" }] }), { session: luis })).toBe(true)
    expect(sharing.sees(view({ audience: [{ kind: ViewAudience.role, id: "sales" }] }), { session: marta })).toBe(false)
    expect(sharing.sees(view({ audience: [{ kind: ViewAudience.team, id: "north" }] }), { session: marta })).toBe(true)
    expect(sharing.sees(view({ audience: [{ kind: ViewAudience.tenant, id: "acme" }] }), { session: marta })).toBe(true)
    expect(
      sharing.sees(view({ audience: [{ kind: ViewAudience.tenant, id: "acme" }] }), {
        session: person("x", [], [], "globex"),
      }),
    ).toBe(false)
    expect(sharing.sees(view({ shared: true }), { session: marta })).toBe(true)
    expect(isSharedView(view({ shared: true }))).toBe(true)
    expect(isSharedView(view({ audience: [] }))).toBe(false)
  })

  test("only the owner changes or deletes a view, unless canManage allows it", () => {
    expect(sharing.checkEdit(view(), { session: ana })).toBe(true)
    expect(sharing.checkRemove(view(), { session: luis })).toEqual({
      allowed: false,
      reason: "only whoever saved Big deals can change it",
    })
    const managed = defineViewSharing({ canManage: (_view, session) => session?.can(ViewUse.manage) ?? false })
    expect(managed.checkRemove(view(), { session: luis })).toBe(true)
  })

  test("sharing needs the share use and an audience the session belongs to", () => {
    expect(sharing.audiences({ session: ana })).toEqual([
      { kind: ViewAudience.tenant, id: "acme" },
      { kind: ViewAudience.role, id: "sales" },
      { kind: ViewAudience.team, id: "north" },
    ])
    expect(sharing.checkShare(view(), [{ kind: ViewAudience.role, id: "sales" }], { session: ana })).toBe(true)
    expect(
      sharing.checkShare(view(), [{ kind: ViewAudience.role, id: "support", label: "Support" }], { session: ana }),
    ).toEqual({
      allowed: false,
      reason: "you can't share with Support",
    })
    expect(
      sharing.checkShare(view({ owner: "ivo" }), [{ kind: ViewAudience.role, id: "sales" }], { session: intern }),
    ).toEqual({
      allowed: false,
      reason: "you can't share views",
    })
    expect(sharing.checkShare(view(), [{ kind: ViewAudience.role, id: "sales" }], { session: luis })).toEqual({
      allowed: false,
      reason: "only whoever saved Big deals can change it",
    })
  })
})

describe("memoryViewStore", () => {
  test("keeps each tenant's views apart", async () => {
    const store = memoryViewStore([{ ...view(), tenant: "acme" }])
    expect(await store.get("v1", { tenant: "acme" })).toMatchObject({ label: "Big deals" })
    expect(await store.get("v1", { tenant: "globex" })).toBeUndefined()
    expect(await store.list("customers", { tenant: "globex" })).toEqual([])
  })
})

function server(options: { store?: ReturnType<typeof memoryViewStore>; who: () => Session | undefined }) {
  const handler = viewsHandler({ store: options.store ?? memoryViewStore(), session: options.who })
  return async (input: string, init: RequestInit): Promise<Response> => {
    const url = new URL(input, "https://app.test")
    const id = url.pathname.replace(/^\/api\/views\/?/u, "")
    const request = new Request(url, init)
    const context = { params: Promise.resolve(id === "" ? {} : { id: [decodeURIComponent(id)] }) }
    const method = (init.method ?? "GET").toUpperCase()
    if (method === HttpMethod.get) return handler.GET(request, context)
    if (method === HttpMethod.post) return handler.POST(request, context)
    if (method === HttpMethod.put) return handler.PUT(request, context)
    if (method === HttpMethod.patch) return handler.PATCH(request, context)
    return handler.DELETE(request, context)
  }
}

describe("viewsHandler and restViews", () => {
  test("a view shared with a role reaches a colleague, who can't change or delete it", async () => {
    let who: Session = ana
    const fetch = server({ who: () => who })
    const sharingView = () => defineView(backoffice().customers, { store: restViews({ fetch }), sharing, url: false })
    const mine = sharingView()
    mine.setSearch("big")
    const saved = await mine.views.save("Big deals", { session: ana, signal: signal() })
    expect(saved.owner).toBe("ana")
    expect(mine.views.checkShare(saved.id, [{ kind: ViewAudience.role, id: "sales" }], { session: ana })).toBe(true)
    const shared = await mine.views.share(saved.id, [{ kind: ViewAudience.role, id: "sales" }], { session: ana })
    expect(shared.audience).toEqual([{ kind: ViewAudience.role, id: "sales" }])

    who = luis
    const theirs = sharingView()
    expect((await theirs.views.load({ session: luis })).map((entry) => entry.label)).toEqual(["Big deals"])
    expect(theirs.views.checkRemove(saved.id, { session: luis })).toEqual({
      allowed: false,
      reason: "only whoever saved Big deals can change it",
    })
    await expect(theirs.views.remove(saved.id, { session: luis })).rejects.toBeInstanceOf(AppActionRefusedError)
    expect(theirs.views.list()).toHaveLength(1)

    who = marta
    expect(await sharingView().views.load({ session: marta })).toEqual([])

    who = ana
    await mine.views.share(saved.id, [], { session: ana })
    who = luis
    expect(await theirs.views.load({ session: luis })).toEqual([])
  })

  test("the server refuses with 403 and the reason, and answers 404 for a view the session doesn't see", async () => {
    const store = memoryViewStore([
      { ...view({ audience: [{ kind: ViewAudience.team, id: "north" }] }), tenant: "acme" },
    ])
    let who: Session | undefined = marta
    const fetch = server({ store, who: () => who })
    const remove = await fetch("/api/views/v1", { method: "DELETE" })
    expect(remove.status).toBe(403)
    expect(await remove.json()).toMatchObject({ detail: "only whoever saved Big deals can change it" })
    const share = await fetch("/api/views/v1", {
      method: "PATCH",
      body: JSON.stringify({ audience: [{ kind: ViewAudience.tenant, id: "acme" }] }),
    })
    expect(share.status).toBe(403)
    who = luis
    expect((await fetch("/api/views/v1", { method: "GET" })).status).toBe(404)
    expect((await fetch("/api/views/v1", { method: "DELETE" })).status).toBe(404)
    who = person("ana", ["sales"], ["north"], "globex")
    expect((await fetch("/api/views/v1", { method: "GET" })).status).toBe(404)
    expect(await (await fetch("/api/views?resource=customers", { method: "GET" })).json()).toEqual([])
    who = undefined
    expect((await fetch("/api/views?resource=customers", { method: "GET" })).status).toBe(401)
    who = ana
    expect((await fetch("/api/views/v1", { method: "DELETE" })).status).toBe(204)
    expect(await store.get("v1", { tenant: "acme" })).toBeUndefined()
  })

  test("refuses a share outside the session's groups, and hides a colleague's default", async () => {
    const store = memoryViewStore([
      { ...view({ isDefault: true, audience: [{ kind: ViewAudience.role, id: "sales" }] }), tenant: "acme" },
    ])
    let who: Session = ana
    const fetch = server({ store, who: () => who })
    const created = await fetch("/api/views", {
      method: "POST",
      body: JSON.stringify({
        label: "Support queue",
        resource: "customers",
        audience: [{ kind: ViewAudience.role, id: "support" }],
      }),
    })
    expect(created.status).toBe(403)
    expect(await created.json()).toMatchObject({ detail: "you can't share with support" })
    who = luis
    const listed: unknown = await (await fetch("/api/views?resource=customers", { method: "GET" })).json()
    expect(listed).toEqual([expect.objectContaining({ id: "v1", owner: "ana" })])
    expect(listed).toEqual([expect.not.objectContaining({ isDefault: true })])
  })

  test("a tenant the session isn't in answers 404", async () => {
    const tenant = defineTenant({
      location: { kind: TenantLocation.path },
      list: () => Promise.resolve([{ id: "acme", name: "Acme" }]),
    })
    const handler = viewsHandler({ store: memoryViewStore(), tenant, session: () => ana })
    const response = await handler.GET(new Request("https://app.test/t/globex/api/views?resource=customers"), {
      params: Promise.resolve({ tenant: "globex" }),
    })
    expect(response.status).toBe(404)
    const own = await handler.GET(new Request("https://app.test/t/acme/api/views?resource=customers"), {
      params: Promise.resolve({ tenant: "acme" }),
    })
    expect(own.status).toBe(200)
  })
})

describe("defineView's sharing", () => {
  test("a view kept in this browser isn't shared", async () => {
    const local = defineView(backoffice().customers, { url: false })
    const saved = await local.views.save("Mine", { session: ana })
    expect(local.views.checkShare(saved.id, [{ kind: ViewAudience.role, id: "sales" }], { session: ana })).toEqual({
      allowed: false,
      reason: "this view is kept only in this browser",
    })
    await expect(
      local.views.share(saved.id, [{ kind: ViewAudience.role, id: "sales" }], { session: ana }),
    ).rejects.toThrow("this view is kept only in this browser")
    expect(local.views.checkShare("nope", [], { session: ana })).toEqual({
      allowed: false,
      reason: "there is no saved view named nope",
    })
  })
})
