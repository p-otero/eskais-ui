import { describe, expect, test } from "vitest"

import { ActionRefusedError } from "../../src/index.ts"
import { isSharedView } from "../../src/entry/blocks.ts"
import { ViewAudience } from "../../src/index.ts"
import {
  createSession,
  defineView,
  defineViewSharing,
  restViews,
  type SavedView,
  type Session,
  HttpMethod,
} from "../../src/index.ts"
import { defineTenant, TenantLocation } from "../../src/entry/settings.ts"
import { backoffice, signal } from "../fixtures.ts"
import { viewsBackend } from "./views-backend.ts"
import { allowed, denied } from "../decisions.ts"

type User = { id: string; roles: string[]; teams: string[] }

const Permission = { viewsShare: "views.share", viewsManage: "views.manage" } as const

const person = (id: string, roles: string[] = [], teams: string[] = [], tenant = "acme", share = true): Session<User> =>
  createSession({
    user: { id, roles, teams },
    tenant,
    permissions: share ? [Permission.viewsManage, Permission.viewsShare] : [Permission.viewsManage],
  })

const ana = person("ana", ["sales"], ["north"])
const luis = person("luis", ["sales"], ["south"])
const marta = person("marta", ["support"], ["north"])
const intern = person("ivo", ["sales"], [], "acme", false)

const sharing = defineViewSharing({ canShare: (_view, session) => session?.has(Permission.viewsShare) ?? false })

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
    expect(sharing.checkEdit(view(), { session: ana })).toEqual(allowed)
    expect(sharing.checkRemove(view(), { session: luis })).toEqual(denied("only whoever saved Big deals can change it"))
    const managed = defineViewSharing({ canManage: (_view, session) => session?.has(Permission.viewsManage) ?? false })
    expect(managed.checkRemove(view(), { session: luis })).toEqual(allowed)
  })

  test("sharing needs the share use and an audience the session belongs to", () => {
    expect(sharing.audiences({ session: ana })).toEqual([
      { kind: ViewAudience.tenant, id: "acme" },
      { kind: ViewAudience.role, id: "sales" },
      { kind: ViewAudience.team, id: "north" },
    ])
    expect(sharing.checkShare(view(), [{ kind: ViewAudience.role, id: "sales" }], { session: ana })).toEqual(allowed)
    expect(
      sharing.checkShare(view(), [{ kind: ViewAudience.role, id: "support", label: "Support" }], { session: ana }),
    ).toEqual(denied("you can't share with Support"))
    expect(
      sharing.checkShare(view({ owner: "ivo" }), [{ kind: ViewAudience.role, id: "sales" }], { session: intern }),
    ).toEqual(denied("you can't share views"))
    expect(sharing.checkShare(view(), [{ kind: ViewAudience.role, id: "sales" }], { session: luis })).toEqual(
      denied("only whoever saved Big deals can change it"),
    )
  })
})

describe("restViews", () => {
  test("a view shared with a role reaches a colleague, who can't change or delete it", async () => {
    const backend = viewsBackend(sharing, ana)
    const sharingView = () =>
      defineView(backoffice().customers, {
        store: restViews("/api/views", { fetch: backend.fetch }),
        sharing,
        url: false,
      })
    const mine = sharingView()
    mine.setSearch("big")
    const saved = await mine.views.save("Big deals", { session: ana, signal: signal() })
    expect(saved.owner).toBe("ana")
    expect(mine.views.checkShare(saved.id, [{ kind: ViewAudience.role, id: "sales" }], { session: ana })).toEqual(
      allowed,
    )
    const shared = await mine.views.share(saved.id, [{ kind: ViewAudience.role, id: "sales" }], { session: ana })
    expect(shared.audience).toEqual([{ kind: ViewAudience.role, id: "sales" }])

    backend.signIn(luis)
    const theirs = sharingView()
    expect((await theirs.views.load({ session: luis })).map((entry) => entry.label)).toEqual(["Big deals"])
    expect(theirs.views.checkRemove(saved.id, { session: luis })).toEqual(
      denied("only whoever saved Big deals can change it"),
    )
    await expect(theirs.views.remove(saved.id, { session: luis })).rejects.toBeInstanceOf(ActionRefusedError)
    expect(theirs.views.list()).toHaveLength(1)

    backend.signIn(marta)
    expect(await sharingView().views.load({ session: marta })).toEqual([])

    backend.signIn(ana)
    await mine.views.share(saved.id, [], { session: ana })
    backend.signIn(luis)
    expect(await theirs.views.load({ session: luis })).toEqual([])
  })

  test("calls the contract's URLs with the session's tenant, and reads a refusal's reason", async () => {
    const calls: { url: string; method: string | undefined; tenant: string | null }[] = []
    const store = restViews<unknown>("/api/views", {
      tenant: defineTenant({
        location: { kind: TenantLocation.path },
        list: () => Promise.resolve([{ id: "acme", name: "Acme" }]),
      }),
      fetch: (input, init) => {
        calls.push({ url: String(input), method: init?.method, tenant: new Headers(init?.headers).get("x-tenant-id") })
        return Promise.resolve(
          init?.method === HttpMethod.get
            ? Response.json([view(), { nonsense: true }])
            : Response.json({ status: 403, detail: "only whoever saved Big deals can change it" }, { status: 403 }),
        )
      },
    })
    const context = { session: ana, signal: signal() }
    expect(await store.list("customers", context)).toEqual([view()])
    await expect(store.save(view({ id: "v/1" }), context)).rejects.toMatchObject({
      error: { kind: "forbidden", message: "only whoever saved Big deals can change it" },
    })
    await expect(store.remove("v/1", context)).rejects.toMatchObject({ error: { kind: "forbidden" } })
    expect(calls).toEqual([
      { url: "/api/views?resource=customers", method: "GET", tenant: "acme" },
      { url: "/api/views/v%2F1", method: "PUT", tenant: "acme" },
      { url: "/api/views/v%2F1", method: "DELETE", tenant: "acme" },
    ])
  })
})

describe("defineView's sharing", () => {
  test("a view kept in this browser isn't shared", async () => {
    const local = defineView(backoffice().customers, { url: false })
    const saved = await local.views.save("Mine", { session: ana })
    expect(local.views.checkShare(saved.id, [{ kind: ViewAudience.role, id: "sales" }], { session: ana })).toEqual(
      denied("this view is kept only in this browser"),
    )
    await expect(
      local.views.share(saved.id, [{ kind: ViewAudience.role, id: "sales" }], { session: ana }),
    ).rejects.toThrow("this view is kept only in this browser")
    expect(local.views.checkShare("nope", [], { session: ana })).toEqual(denied("there is no saved view named nope"))
  })
})
