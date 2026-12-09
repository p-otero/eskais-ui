import { describe, expect, test, vi } from "vitest"
import { z } from "zod"

import {
  ActionTargetKind,
  AppActionRefusedError,
  createIdleTimeout,
  createSession,
  defineAction,
  defineCapability,
  defineConsent,
  defineErrors,
  defineNav,
  defineQueryCodec,
  defineResource,
  defineSettings,
  defineShortcuts,
  defineUpload,
  defineUrlState,
  defineValues,
  defineWorkflow,
  isIdleTimeout,
  memoryPreferences,
  memoryRouter,
  memoryService,
  navItem,
  settingsItem,
  settingsTitle,
  UploadTransportKind,
} from "../../src/index.ts"
import { backoffice, CustomerStatus, type Customer } from "../fixtures.ts"

const file = (name: string, size: number, type = "text/plain") => new File(["x".repeat(size)], name, { type })

describe("definitions mirror their options and name themselves by id", () => {
  test("a workflow, an errors policy, a URL state and a query codec keep what they were given", () => {
    const { customers } = backoffice()
    const status = defineValues(CustomerStatus)
    const workflowOptions = { resource: customers, field: "status" as const, states: status }
    expect(defineWorkflow(workflowOptions).options).toBe(workflowOptions)
    const errorsOptions = { retry: { attempts: 0 } }
    expect(defineErrors(errorsOptions).options).toBe(errorsOptions)
    const urlOptions = { key: "list" }
    expect(defineUrlState(z.object({ page: z.number().default(1) }), urlOptions).options).toBe(urlOptions)
    const grammar = { prefix: "c." }
    const codec = defineQueryCodec(grammar)
    expect(codec.options).toBe(grammar)
    expect(codec.grammar).toBe(grammar)
  })

  test("a consent's id is its document", () => {
    const consent = defineConsent({ document: "terms", version: "2", href: "/terms" })
    expect(consent.id).toBe("terms")
  })

  test("settings take an id, and the deprecated key still names them", () => {
    const schema = z.object({ dense: z.boolean() })
    const settings = defineSettings({ id: "look", schema, defaults: { dense: false }, storage: memoryPreferences() })
    expect(settings.id).toBe("look")
    expect(settings.key).toBe("look")
    expect(settingsItem(settings, { to: "/settings" }).id).toBe("settings.look")
    const legacy = defineSettings({ key: "old", schema, defaults: { dense: false }, storage: memoryPreferences() })
    expect(legacy.id).toBe("old")
    expect(settingsItem(legacy, { to: "/settings" }).id).toBe("settings.old")
    expect(settingsTitle(legacy, undefined)).toBe(settingsTitle(settings, undefined))
  })
})

describe("uploads partition and say why a file is too large", () => {
  test("partition and issueOf answer what the deprecated check and checkSize did", async () => {
    const upload = defineUpload<string>({
      accept: ["text/plain"],
      maxSize: 4,
      transport: { kind: UploadTransportKind.custom, send: () => Promise.resolve("ok") },
    })
    const files = [file("a.txt", 2), file("b.png", 2, "image/png"), file("c.txt", 9)]
    const parted = upload.partition(files)
    expect(parted.accepted.map((entry) => entry.name)).toEqual(["a.txt"])
    expect(parted.rejected.map((issue) => issue.file)).toEqual(["b.png", "c.txt"])
    expect(upload.check(files)).toEqual(parted)
    expect(upload.issueOf(file("c.txt", 9))?.file).toBe("c.txt")
    expect(upload.issueOf(file("a.txt", 2))).toBeUndefined()
    expect(upload.checkSize(file("c.txt", 9))).toEqual(upload.issueOf(file("c.txt", 9)))
    const prepared = file("a.txt", 2)
    expect(await upload.prepare(prepared, { signal: new AbortController().signal })).toBe(prepared)
    expect(await upload.prepare(prepared)).toBe(prepared)
    expect(await upload.prepare(prepared, new AbortController().signal)).toBe(prepared)
  })
})

describe("acts run their checks", () => {
  test("execute with a session runs check and rejects a refusal with the tagged error, without running", async () => {
    const { customers, customerService } = backoffice()
    const [row] = customerService.rows()
    const run = vi.fn(() => Promise.resolve("done"))
    const block = defineAction<Customer, void, string>({
      id: "customers.block",
      label: "Block",
      resource: customers,
      can: (_row, session) => (session?.user === "ana" ? true : { allowed: false, reason: "Only Ana blocks." }),
      run,
    })
    const target = { kind: ActionTargetKind.row, row: row! } as const
    const refused = await block
      .execute(target, undefined, { session: createSession({ user: "bo" }) })
      .catch((error: unknown) => error)
    expect(refused).toBeInstanceOf(AppActionRefusedError)
    expect(String(refused)).toContain("[unavailable:customers.block]")
    expect(String(refused)).toContain("Only Ana blocks.")
    expect(run).not.toHaveBeenCalled()
    expect(await block.execute(target, undefined, { session: createSession({ user: "ana" }) })).toBe("done")
    expect(await block.execute(target, undefined)).toBe("done")
    const denyAll = createSession({ user: "ana", can: () => false })
    expect(block.check(target, { session: denyAll })).not.toBe(true)
    const own = defineAction<Customer, void, string>({ id: "customers.note", requires: false, run })
    expect(own.check(target, { session: denyAll })).toBe(true)
    expect(await own.execute(target, undefined, { session: denyAll })).toBe("done")
  })

  test("setCollapsed returns Allowed and refuses a group that doesn't exist or doesn't fold", () => {
    const { customers, countries } = backoffice()
    const nav = defineNav({
      items: [
        { group: "main", items: [navItem(customers)] },
        { group: "reference", collapsible: true, items: [navItem(countries)] },
      ],
    })
    expect(nav.setCollapsed("reference", true)).toBe(true)
    expect(nav.isCollapsed("reference")).toBe(true)
    expect(nav.setCollapsed("main", true)).toEqual({ allowed: false, reason: 'the group "main" doesn\'t fold' })
    expect(nav.setCollapsed("nope", true)).toEqual({ allowed: false, reason: 'no group named "nope"' })
  })
})

describe("predicates get the session", () => {
  test("a nav item's can and a shortcut's when get the session, and may answer a message", () => {
    const admin = createSession({ user: "admin" })
    const can = (session: unknown) =>
      session === admin ? true : { allowed: false as const, reason: () => "Admins only." }
    const nav = defineNav({ items: [{ id: "audit", label: "Audit", to: "/audit", can }] })
    expect(nav.checkNavigate("audit")).toEqual({ allowed: false, reason: "Admins only." })
    expect(nav.checkNavigate("audit", { session: admin })).toBe(true)
    expect(nav.visibleItems().map((item) => item.id)).toEqual([])
    expect(nav.visibleItems({ session: admin }).map((item) => item.id)).toEqual(["audit"])
    const ran = vi.fn()
    const shortcuts = defineShortcuts([{ id: "audit", keys: "g a", label: "Audit", when: can, run: ran }])
    expect(shortcuts.check("audit")).toEqual({ allowed: false, reason: "Admins only." })
    expect(shortcuts.run("audit", { session: admin })).toBe(true)
    expect(ran).toHaveBeenCalledWith(expect.objectContaining({ session: admin }))
  })

  test("a resource's can gets the session check was given", () => {
    const seen: unknown[] = []
    const session = createSession({ user: "ana" })
    const notes = defineResource<{ id: number }>()({
      key: "notes",
      schema: z.object({ id: z.number() }),
      service: memoryService(z.object({ id: z.number() })),
      can: (_action, _row, asking) => {
        seen.push(asking)
        return true
      },
    })
    notes.check("list", undefined, { session })
    expect(seen).toEqual([session])
  })

  test("a capability's requires gets the session and may refuse with its own reason", () => {
    const owner = createSession({ user: "owner" })
    const transfer = defineCapability<void>({
      id: "store.transfer",
      requires: (_subject, session) => session === owner || { allowed: false, reason: () => "Only the owner." },
      reason: "Not now.",
    })
    expect(transfer.check(undefined, { session: owner })).toBe(true)
    expect(transfer.check(undefined)).toEqual({ allowed: false, reason: "Only the owner." })
    expect(transfer.state(undefined)).toEqual({
      allowed: { allowed: false, reason: "Only the owner." },
      enabled: false,
      reason: "Only the owner.",
    })
  })
})

describe("the nav attaches a router and a session", () => {
  test("attach binds them while attached, records the router's pages, and the detach unbinds", () => {
    const { customers, countries } = backoffice()
    const nav = defineNav({ items: [navItem(customers), navItem(countries)] })
    const router = memoryRouter("/customers")
    const session = createSession({ user: "ana" })
    const changed = vi.fn()
    nav.subscribe(changed)
    const detach = nav.attach({ router, session })
    expect(changed).toHaveBeenCalled()
    expect(nav.router).toBe(router)
    expect(nav.session).toBe(session)
    expect(nav.current()?.id).toBe("customers")
    router.navigate("/countries")
    expect(nav.getSnapshot().recents).toEqual(["countries", "customers"])
    expect(nav.navigate("customers")).toBe(true)
    expect(router.location().pathname).toBe("/customers")
    detach()
    expect(nav.router).not.toBe(router)
    expect(nav.session).toBeUndefined()
  })
})

describe("instances are told from options by how they were made", () => {
  test("isIdleTimeout reads the brand, not the shape", () => {
    const timeout = createIdleTimeout({ after: 1000, crossTab: false })
    expect(isIdleTimeout(timeout)).toBe(true)
    expect(isIdleTimeout({ after: 1000 })).toBe(false)
    expect(isIdleTimeout({ ...timeout })).toBe(false)
  })
})
