import { QueryClient } from "@tanstack/react-query"
import { act, renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { describe, expect, test, vi } from "vitest"
import { z } from "zod"

import en from "../../locales/en.json"
import {
  ActionTargetKind,
  createSession,
  createSessionHolds,
  defineAction,
  defineCapability,
  defineLocale,
  defineNav,
  defineUpload,
  defineUrlState,
  defineValues,
  defineWorkflow,
  JobState,
  memoryRouter,
  navItem,
  UploadTransportKind,
  type RouterAdapter,
  type Session,
} from "../../src/index.ts"
import {
  DataLayer,
  useActionDialog,
  useCapability,
  useDocumentTitle,
  useIdleHold,
  useNav,
  useUpload,
  useUrlState,
  useWorkflow,
} from "../../src/react/index.ts"
import { backoffice, CustomerStatus, type Customer } from "../fixtures.ts"

const locale = defineLocale("en", { base: en })

function layer(router: RouterAdapter = memoryRouter(), session: Session = createSession({ user: { name: "Ana" } })) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <DataLayer client={client} router={router} locale={locale} session={session}>
        {children}
      </DataLayer>
    )
  }
}

describe("hooks take their target and options in one way", () => {
  test("useNav follows the DataLayer's router and session for a nav that has neither", async () => {
    const { customers, countries } = backoffice()
    const admin = createSession({ user: "admin" })
    const nav = defineNav({
      items: [
        navItem(customers),
        navItem(countries),
        { id: "audit", label: "Audit", to: "/audit", can: (session) => session === admin },
      ],
    })
    const router = memoryRouter("/countries")
    const { result } = renderHook(() => useNav(nav), { wrapper: layer(router, admin) })
    expect(result.current.router).toBe(router)
    expect(result.current.current?.id).toBe("countries")
    expect(result.current.items.map((item) => item.id)).toContain("audit")
    act(() => {
      expect(result.current.navigate("customers")).toBe(true)
    })
    await waitFor(() => expect(result.current.location.pathname).toBe("/customers"))
  })

  test("useDocumentTitle and useIdleHold take { enabled }; their booleans still work", () => {
    const { customers } = backoffice()
    const nav = defineNav({ items: [navItem(customers)] })
    document.title = "before"
    const title = renderHook(({ enabled }) => useDocumentTitle(nav, "/customers", { enabled }), {
      wrapper: layer(),
      initialProps: { enabled: false },
    })
    expect(document.title).toBe("before")
    title.rerender({ enabled: true })
    expect(document.title).not.toBe("before")
    const holds = createSessionHolds()
    const hold = renderHook(({ enabled }) => useIdleHold("upload", { enabled, holds }), {
      initialProps: { enabled: true },
    })
    expect(holds.getSnapshot()).toEqual(["upload"])
    hold.rerender({ enabled: false })
    expect(holds.getSnapshot()).toEqual([])
    const legacy = renderHook(() => useIdleHold("save", true, holds))
    expect(holds.getSnapshot()).toEqual(["save"])
    legacy.unmount()
    hold.unmount()
  })

  test("useActionDialog takes the target second, and onSuccess gets the success message", async () => {
    const { customers, customerService } = backoffice()
    const [row] = customerService.rows()
    const seen: unknown[] = []
    const rename = defineAction<Customer, void, string>({
      id: "customers.rename",
      label: "Rename",
      resource: customers,
      success: "Renamed.",
      run: (target) => {
        seen.push(target)
        return Promise.resolve("ok")
      },
    })
    const onSuccess = vi.fn()
    const target = { kind: ActionTargetKind.row, row: row! } as const
    const { result } = renderHook(() => useActionDialog(rename, target, { onSuccess }), { wrapper: layer() })
    expect(result.current.allowed).toBe(true)
    await act(() => result.current.submit())
    expect(seen).toEqual([target])
    expect(onSuccess).toHaveBeenCalledWith("ok", "Renamed.")
  })

  test("useWorkflow names the transitions steps, and keeps transitions", () => {
    const { customers, customerService } = backoffice()
    const [row] = customerService.rows()
    const workflow = defineWorkflow({ resource: customers, field: "status", states: defineValues(CustomerStatus) })
    const { result } = renderHook(() => useWorkflow(workflow, row), { wrapper: layer() })
    expect(result.current.steps.length).toBeGreaterThan(0)
    expect(result.current.transitions).toBe(result.current.steps)
  })

  test("useCapability takes { target } and answers allowed", () => {
    const asked: unknown[] = []
    const session = createSession({
      user: "ana",
      can: (_operation, target) => {
        asked.push(target)
        return true
      },
    })
    const issue = defineCapability<void>({ id: "invoices.issue", requires: () => true, reason: "No.", permission: "x" })
    const { result } = renderHook(() => useCapability(issue, undefined, { target: { resource: "invoices" } }), {
      wrapper: layer(memoryRouter(), session),
    })
    expect(result.current.allowed).toBe(true)
    expect(asked).toEqual([{ resource: "invoices" }])
  })

  test("useUrlState takes a defineUrlState", () => {
    const state = defineUrlState(z.object({ page: z.coerce.number().default(1) }))
    const router = memoryRouter("/list?page=3")
    const { result } = renderHook(() => useUrlState(state), { wrapper: layer(router) })
    expect(result.current[0]).toEqual({ page: 3 })
    act(() => result.current[1]({ page: 4 }))
    expect(router.location().search).toBe("?page=4")
  })

  test("useUpload calls onSuccess for each stored file, whose status is done", async () => {
    const upload = defineUpload({
      transport: { kind: UploadTransportKind.custom, send: (file) => Promise.resolve(`stored/${file.name}`) },
    })
    const onSuccess = vi.fn()
    const { result } = renderHook(() => useUpload(upload, { onSuccess }), { wrapper: layer() })
    act(() => {
      result.current.add([new File(["x"], "a.pdf")])
    })
    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1))
    expect(result.current.items[0]?.status).toBe(JobState.done)
    expect(result.current.items[0]?.state).toBe(JobState.done)
  })
})
