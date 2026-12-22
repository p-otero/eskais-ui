import { z } from "zod"

import { checkAction } from "../../src/entry/blocks.ts"
import { runGoverned } from "../../src/action/governed.ts"
import { describe, expect, test, vi } from "vitest"

import {
  createSession,
  data,
  defineAction,
  defineErrors,
  defineNav,
  defineResource,
  defineShortcuts,
  defineUrlState,
  defineValues,
  flagField,
  memoryRouter,
  memoryService,
  navItem,
  ResourceAction,
  TargetKind,
  ActionRefusedError,
} from "../../src/index.ts"
import { createIdleTimeout, isIdleTimeout } from "../../src/session/idle-timeout.ts"
import { defineConsent, defineWorkflow } from "../../src/entry/features.ts"
import { defineQueryCodec } from "../../src/entry/auth.ts"
import { defineSettings, memoryPreferences, settingsItem } from "../../src/entry/settings.ts"
import { defineUpload, UploadTransportKind } from "../../src/entry/files.ts"
import { backoffice } from "../fixtures.ts"
import { allowed, denied } from "../decisions.ts"

const file = (name: string, size: number, type = "text/plain") => new File(["x".repeat(size)], name, { type })

describe("definitions mirror their options and name themselves by id", () => {
  test("a workflow, an errors policy, a URL state and a query codec keep what they were given", () => {
    const { customers } = backoffice()
    const status = defineValues({ active: "Active", blocked: "Blocked" })
    const workflowOptions = { resource: customers, field: "status" as const, states: status }
    expect(defineWorkflow(workflowOptions).options).toBe(workflowOptions)
    const errorsOptions = { retry: { attempts: 0 } }
    expect(defineErrors(errorsOptions).options).toBe(errorsOptions)
    const urlOptions = { key: "list" }
    expect(defineUrlState(z.object({ page: z.number().default(1) }), urlOptions).options).toBe(urlOptions)
    const grammar = { prefix: "c." }
    const codec = defineQueryCodec(grammar)
    expect(codec.options).toBe(grammar)
  })

  test("a consent's id is its document", () => {
    const consent = defineConsent({ document: "terms", version: "2", href: "/terms" })
    expect(consent.id).toBe("terms")
  })

  test("settings name their page after their id", () => {
    const settings = defineSettings({
      id: "look",
      fields: {
        dense: flagField(),
      },
      defaults: { dense: false },
      storage: memoryPreferences(),
    })
    expect(settings.id).toBe("look")
    expect(settingsItem(settings, { to: "/settings" }).id).toBe("settings.look")
  })
})

describe("uploads partition and say why a file is too large", () => {
  test("partition and issueOf check the files, and prepare takes a signal", async () => {
    const upload = defineUpload<string>({
      accept: ["text/plain"],
      maxSize: 4,
      transport: { kind: UploadTransportKind.custom, send: () => Promise.resolve("ok") },
    })
    const files = [file("a.txt", 2), file("b.png", 2, "image/png"), file("c.txt", 9)]
    const parted = upload.partition(files)
    expect(parted.accepted.map((entry) => entry.name)).toEqual(["a.txt"])
    expect(parted.rejected.map((issue) => issue.file)).toEqual(["b.png", "c.txt"])
    expect(upload.issueOf(file("c.txt", 9))?.file).toBe("c.txt")
    expect(upload.issueOf(file("a.txt", 2))).toBeUndefined()
    const prepared = file("a.txt", 2)
    expect(await upload.prepare(prepared, { signal: new AbortController().signal })).toBe(prepared)
    expect(await upload.prepare(prepared)).toBe(prepared)
  })
})

describe("acts run their checks", () => {
  test("a run checks, without a session as anonymous, rejects a refusal with the tagged error without running, and check: false skips it", async () => {
    const { customers, customerService } = backoffice()
    const [row] = customerService.rows()
    const run = vi.fn(() => Promise.resolve("done"))
    const block = defineAction(customers, {
      id: "customers.block",
      label: "Block",
      can: ({ has }) => has("customers.block") || { allowed: false, reason: "Only Ana blocks." },
      run,
    })
    const target = { kind: TargetKind.row, row: row! } as const
    const bo = createSession({ user: "bo" })
    const ana = createSession({ user: "ana", permissions: ["customers.block"] })
    const refused = await runGoverned(block, target, undefined, { session: bo }).catch((error: unknown) => error)
    expect(refused).toBeInstanceOf(ActionRefusedError)
    expect(String(refused)).toContain("[refused:customers.block]")
    expect(String(refused)).toContain("Only Ana blocks.")
    expect(run).not.toHaveBeenCalled()
    expect(await runGoverned(block, target, undefined, { session: ana })).toBe("done")
    await expect(runGoverned(block, target, undefined)).rejects.toThrow("Only Ana blocks.")
    expect(await runGoverned(block, target, undefined, { check: false })).toBe("done")
    expect(checkAction(block, target, { session: bo })).not.toEqual(allowed)
    const own = defineAction(customers, { id: "customers.note", run })
    expect(checkAction(own, target, { session: bo })).toEqual(allowed)
    expect(await runGoverned(own, target, undefined, { session: bo })).toBe("done")
  })

  test("setCollapsed returns Allowed and refuses a group that doesn't exist or doesn't fold", () => {
    const { customers, countries } = backoffice()
    const nav = defineNav({
      items: [
        { group: "main", items: [navItem(customers)] },
        { group: "reference", collapsible: true, items: [navItem(countries)] },
      ],
    })
    expect(nav.setCollapsed("reference", true)).toEqual(allowed)
    expect(nav.isCollapsed("reference")).toBe(true)
    expect(nav.setCollapsed("main", true)).toEqual(denied('the group "main" doesn\'t fold'))
    expect(nav.setCollapsed("nope", true)).toEqual(denied('no group named "nope"'))
  })
})

const adminsOnly = () => "Admins only."

describe("predicates get the person", () => {
  test("a nav item's can gets the permissions, a shortcut's the session, and both may answer a message", () => {
    const admin = createSession({ user: "admin", permissions: ["audit.read"] })
    const nav = defineNav({
      items: [
        {
          id: "audit",
          label: "Audit",
          to: "/audit",
          can: ({ has }) => has("audit.read") || { allowed: false, reason: adminsOnly },
        },
      ],
    })
    expect(nav.checkNavigate("audit")).toEqual(denied("Admins only."))
    expect(nav.checkNavigate("audit", { session: admin })).toEqual(allowed)
    expect(nav.visibleItems().map((item) => item.id)).toEqual([])
    expect(nav.visibleItems({ session: admin }).map((item) => item.id)).toEqual(["audit"])
    const ran = vi.fn()
    const can = (session: unknown) => (session === admin ? true : { allowed: false as const, reason: adminsOnly })
    const shortcuts = defineShortcuts([{ id: "audit", keys: "g a", label: "Audit", can, run: ran }])
    expect(shortcuts.check("audit")).toEqual(denied("Admins only."))
    expect(shortcuts.run("audit", { session: admin })).toEqual(allowed)
    expect(ran).toHaveBeenCalledWith(expect.objectContaining({ session: admin }))
  })

  test("a resource's can is asked per verb, with the row and the session's person and permissions", () => {
    const seen: unknown[] = []
    const session = createSession({ user: "ana", permissions: ["notes.list"] })
    const notes = defineResource("notes", {
      one: "Note",
      other: "Notes",
      service: memoryService(z.object({ id: z.number() })),
      title: (row) => String(row.id),
      fields: {
        id: data(z.number()),
      },
      can: {
        list: ({ row, has, user }) => {
          seen.push({ verb: ResourceAction.list, row, held: has("notes.list"), user })
          return true
        },
        get: () => {
          seen.push({ verb: ResourceAction.get })
          return true
        },
      },
    })
    notes.check("list", undefined, { session })
    expect(seen).toEqual([{ verb: "list", row: undefined, held: true, user: "ana" }])
  })

  test("an action's can gets the session's person and may refuse with its own reason", () => {
    const owner = createSession({ user: "owner" })
    const transfer = defineAction({
      id: "store.transfer",
      can: ({ user }) => user === "owner" || { allowed: false, reason: () => "Only the owner." },
      run: () => Promise.resolve(),
    })
    const none = { kind: TargetKind.none } as const
    expect(checkAction(transfer, none, { session: owner })).toEqual(allowed)
    expect(checkAction(transfer, none)).toEqual(denied("Only the owner."))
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
    expect(nav.navigate("customers")).toEqual(allowed)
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
