import { renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { describe, expect, test, vi } from "vitest"

import {
  AppActionRefusedError,
  createPalette,
  createSession,
  defineAction,
  defineCommand,
  defineLocale,
  defineNav,
  defineSearch,
  defineShortcuts,
  memoryRouter,
  msg,
  navItem,
  PaletteEntryKind,
  paletteValue,
  ResourceAction,
  type Session,
} from "../../src/index.ts"
import { isRecord } from "../../src/core/guards.ts"
import { DataLayer, useSearch } from "../../src/react/index.ts"
import en from "../../locales/en.json"
import es from "../../locales/es.json"
import { backoffice, type Customer } from "../fixtures.ts"

const locale = defineLocale("en", { base: en, messages: { commands: { archive: "Archive done tasks" } } })

const admin = createSession({ user: { id: "a" } })

const wrapper = ({ children }: { children: ReactNode }) => <DataLayer locale={locale}>{children}</DataLayer>

describe("defineCommand", () => {
  test("words its label and confirmation, checks its rule and runs with the session", async () => {
    const run = vi.fn()
    const archive = defineCommand({
      id: "tasks.archive",
      label: msg("commands.archive"),
      can: (session) => session !== undefined || { allowed: false, reason: "Sign in first" },
      confirm: { title: "Archive every done task?", tone: "destructive" },
      shortcut: "mod+shift+a",
      run,
    })
    const worded = archive.in(locale)
    expect(worded.label).toBe("Archive done tasks")
    expect(worded.group).toBe("Commands")
    expect(worded.confirm).toEqual({
      title: "Archive every done task?",
      confirmLabel: "Archive done tasks",
      tone: "destructive",
    })
    expect(archive.destructive).toBe(true)
    expect(archive.check()).toEqual({ allowed: false, reason: "Sign in first" })
    expect(archive.visibleFor()).toBe(true)
    const refused = await archive.execute().catch((error: unknown) => error)
    expect(refused).toBeInstanceOf(AppActionRefusedError)
    expect(String(refused)).toContain("tasks.archive isn't available: Sign in first.")
    expect(run).not.toHaveBeenCalled()
    const router = memoryRouter("/")
    await archive.execute({ session: admin, router })
    expect(run).toHaveBeenCalledWith(expect.objectContaining({ session: admin, router }))
  })

  test("a bare false refuses with `notAllowed`, else in the command's language; one that isn't visible refuses too", () => {
    const billing = defineCommand({ id: "billing.open", label: "Billing", can: () => false, run: () => undefined })
    expect(billing.check({ notAllowed: "You don't have permission" })).toEqual({
      allowed: false,
      reason: "You don't have permission",
    })
    expect(billing.in(defineLocale("es", { base: es })).check()).toEqual({
      allowed: false,
      reason: "el comando «billing.open» no se puede ejecutar aquí",
    })
    expect(billing.confirm).toBeUndefined()
    expect(billing.destructive).toBe(false)
    const hidden = defineCommand({ id: "lab", label: "Lab", visible: () => false, run: () => undefined })
    expect(hidden.visibleFor()).toBe(false)
    expect(hidden.check()).toEqual({ allowed: false, reason: "the palette offers nothing named “lab”" })
  })
})

function office() {
  const shop = backoffice({ count: 30 })
  const archive = defineCommand({
    id: "tasks.archive",
    label: "Archivar",
    group: "Tareas",
    confirm: true,
    run: vi.fn(),
  })
  const hidden = defineCommand({ id: "lab", label: "Laboratorio", visible: () => false, run: vi.fn() })
  const reindex = defineAction({
    id: "reindex",
    label: "Reindexar",
    can: () => ({ allowed: false, reason: "Solo mantenimiento." }),
    run: () => Promise.resolve(),
  })
  const nav = defineNav({
    items: [navItem(shop.customers), navItem(shop.countries)],
    router: memoryRouter("/"),
    shortcuts: defineShortcuts([
      { id: "help", keys: "?", label: "Ayuda", can: (session) => session !== undefined, run: vi.fn() },
    ]),
  })
  nav.attach({ session: admin })
  const search = defineSearch({ resources: [shop.countries] })
  return createPalette({ nav, actions: [reindex], commands: [archive, hidden], search })
}

describe("createPalette", () => {
  test("offers pages, actions off with why, commands and shortcuts; a hidden command isn't there", () => {
    const palette = office()
    const context = { session: admin, locale }
    expect(palette.entries("", context).map(({ value, reason, confirm }) => [value, reason, confirm])).toEqual([
      ["nav:page:customers", undefined, undefined],
      ["nav:page:countries", undefined, undefined],
      ["nav:action:reindex", "Solo mantenimiento.", undefined],
      ["nav:command:tasks.archive", undefined, true],
      ["nav:shortcut:help", undefined, undefined],
    ])
    expect(palette.entries("PAIS", context).map((entry) => entry.value)).toEqual(["nav:page:countries"])
    expect(palette.check(paletteValue(PaletteEntryKind.action, "reindex"), context)).toEqual({
      allowed: false,
      reason: "Solo mantenimiento.",
    })
    expect(palette.check("nav:command:lab", context)).toEqual({
      allowed: false,
      reason: "the palette offers nothing named “nav:command:lab”",
    })
  })

  test("a record runs once a search found it", async () => {
    const palette = office()
    const context = { session: admin, locale }
    expect(palette.find("nav:record:countries:34", context)).toBeUndefined()
    const found = await palette.search("España", context)
    const record = found.find((entry) => entry.kind === PaletteEntryKind.record)
    expect(record).toMatchObject({ value: "nav:record:countries:34", label: "España" })
    expect(palette.check(record!.value, context)).toBe(true)
    expect(palette.find(record!.value, context)).toMatchObject({ hit: { path: "/countries/34" } })
  })
})

describe("defineSearch", () => {
  test("searches each resource the session may list, ranks hits and groups them by resource", async () => {
    const { customers, countries } = backoffice({ count: 30 })
    const all = await customers.service.list(
      { filter: {}, sort: [], size: 100, position: { page: 1 } },
      { signal: new AbortController().signal },
    )
    const target: Customer = all.items[3]!
    const search = defineSearch({ resources: [{ resource: customers, fields: ["email"] }, countries], perResource: 3 })
    const results = await search.query(target.name)
    const group = results.groups.find((entry) => entry.resource === "customers")
    expect(group?.label).toBe("Clientes")
    expect(group?.hits[0]).toEqual(
      expect.objectContaining({
        key: `customers:${String(target.id)}`,
        title: target.name,
        description: target.email,
        path: `/customers/${String(target.id)}`,
        score: 1,
      }),
    )
    expect(results.hits[0]?.score).toBe(1)
    expect(await search.query("a")).toEqual({ text: "a", groups: [], hits: [], failed: [] })
    const spain = await search.query("Espa")
    expect(spain.groups.map((entry) => entry.resource)).toEqual(["countries"])
    expect(spain.hits[0]).toEqual(expect.objectContaining({ title: "España", score: 0.8 }))
  })

  test("leaves out what the session can't list or read, and reports a resource that fails", async () => {
    const { customers, countries } = backoffice({ count: 30 })
    const noCustomers: Session = createSession({
      user: { id: "u" },
      can: (action, subject) =>
        !(isRecord(subject) && subject.resource === "customers" && action === ResourceAction.list),
    })
    const search = defineSearch({ resources: [customers, countries] })
    expect(search.sources({ session: noCustomers }).map((source) => source.resource.key)).toEqual(["countries"])
    const broken = { ...countries, service: { ...countries.service, list: () => Promise.reject(new Error("down")) } }
    const failing = defineSearch({ resources: [broken] })
    const answer = await failing.query("España")
    expect(answer.failed.map((failure) => failure.resource)).toEqual(["countries"])
    expect(answer.failed[0]?.error).toBeInstanceOf(Error)
    const controller = new AbortController()
    const pending = search.query("España", { signal: controller.signal })
    controller.abort()
    await expect(pending).rejects.toMatchObject({ name: "AbortError" })
  })

  test("`useSearch` waits for typing to pause and keeps the last answer while the next loads", async () => {
    const { countries } = backoffice()
    const list = vi.spyOn(countries.service, "list")
    const search = defineSearch({ resources: [countries], debounce: 30 })
    const { result, rerender } = renderHook(({ text }) => useSearch(search, text), {
      wrapper,
      initialProps: { text: "" },
    })
    expect(result.current.isFetching).toBe(false)
    rerender({ text: "Es" })
    expect(result.current.isFetching).toBe(true)
    rerender({ text: "Esp" })
    rerender({ text: "Espa" })
    await waitFor(() => {
      expect(result.current.results?.hits[0]?.title).toBe("España")
    })
    expect(list).toHaveBeenCalledTimes(1)
    expect(result.current.isFetching).toBe(false)
    rerender({ text: "Fra" })
    expect(result.current.results?.text).toBe("Espa")
    await waitFor(() => {
      expect(result.current.results?.hits[0]?.title).toBe("Francia")
    })
    rerender({ text: "F" })
    expect(result.current.results).toBeUndefined()
  })
})
