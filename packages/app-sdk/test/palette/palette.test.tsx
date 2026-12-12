import { renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { describe, expect, test, vi } from "vitest"

import {
  AppActionRefusedError,
  CommandRefused,
  createSession,
  defineCommand,
  defineLocale,
  defineSearch,
  memoryRouter,
  msg,
  ResourceAction,
  type Session,
} from "../../src/index.ts"
import { isRecord } from "../../src/core/guards.ts"
import { DataLayer, useSearch } from "../../src/react/index.ts"
import en from "../../locales/en.json"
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
      when: (session) => session !== undefined || { allowed: false, reason: "Sign in first" },
      confirm: { title: "Archive every done task?" },
      destructive: true,
      shortcut: "mod+shift+a",
      run,
    })
    expect(archive.label(locale)).toBe("Archive done tasks")
    expect(archive.confirm(locale)).toEqual({
      title: "Archive every done task?",
      description: undefined,
      confirmLabel: "Archive done tasks",
    })
    expect(archive.check()).toEqual({ allowed: false, reason: "Sign in first" })
    expect(archive.listed()).toBe(true)
    const refused = await archive.execute().catch((error: unknown) => error)
    expect(refused).toBeInstanceOf(AppActionRefusedError)
    expect(String(refused)).toContain("tasks.archive isn't available: Sign in first.")
    expect(run).not.toHaveBeenCalled()
    const router = memoryRouter("/")
    await archive.execute({ session: admin, router })
    expect(run).toHaveBeenCalledWith(expect.objectContaining({ session: admin, router }))
  })

  test("a refused command with `refused: hide` isn't listed; a bare false refuses with `notAllowed`", () => {
    const hidden = defineCommand({
      id: "billing.open",
      label: "Billing",
      when: () => false,
      refused: CommandRefused.hide,
      run: () => undefined,
    })
    expect(hidden.listed()).toBe(false)
    expect(hidden.check({ notAllowed: "You don't have permission" })).toEqual({
      allowed: false,
      reason: "You don't have permission",
    })
    expect(hidden.confirm()).toBeUndefined()
    expect(hidden.destructive).toBe(false)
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
    expect(result.current.pending).toBe(false)
    rerender({ text: "Es" })
    expect(result.current.pending).toBe(true)
    rerender({ text: "Esp" })
    rerender({ text: "Espa" })
    await waitFor(() => {
      expect(result.current.results?.hits[0]?.title).toBe("España")
    })
    expect(list).toHaveBeenCalledTimes(1)
    expect(result.current.pending).toBe(false)
    rerender({ text: "Fra" })
    expect(result.current.results?.text).toBe("Espa")
    await waitFor(() => {
      expect(result.current.results?.hits[0]?.title).toBe("Francia")
    })
    rerender({ text: "F" })
    expect(result.current.results).toBeUndefined()
  })
})
