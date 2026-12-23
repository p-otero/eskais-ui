import { QueryClient } from "@tanstack/react-query"
import { act, renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { describe, expect, expectTypeOf, test, vi } from "vitest"
import { z } from "zod"

import en from "../../locales/en.json"
import { createSessionHolds } from "../../src/session/holds.ts"
import {
  defineAction,
  defineApp,
  defineLocale,
  defineNav,
  defineUrlState,
  memoryRouter,
  navItem,
  type RouterAdapter,
} from "../../src/index.ts"
import { defineUpload, UploadTransportKind } from "../../src/entry/files.ts"
import { defineWorkflow } from "../../src/entry/features.ts"
import { JobState } from "../../src/entry/live.ts"
import {
  DataLayer,
  useActionDialog,
  useDocumentTitle,
  useNav,
  usePermission,
  useUrlState,
} from "../../src/react/index.ts"
import { useIdleHold } from "../../src/react/entry/auth.ts"
import { useUpload } from "../../src/react/entry/files.ts"
import { useWorkflow } from "../../src/react/entry/features.ts"
import { customerStatus } from "../customer-fields.ts"
import { backoffice, type CustomerStatus } from "../fixtures.ts"
import { allowed } from "../decisions.ts"

const locale = defineLocale("en", { base: en })

function layer(router: RouterAdapter = memoryRouter(), user: unknown = { name: "Ana" }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <DataLayer client={client} router={router} locale={locale} app={defineApp()} user={user}>
        {children}
      </DataLayer>
    )
  }
}

describe("hooks take their target and options in one way", () => {
  test("useNav follows the DataLayer's router and session for a nav that has neither", async () => {
    const { customers, countries } = backoffice()
    const admin = { name: "Admin", permissions: ["audit.read"] }
    const nav = defineNav({
      items: [
        navItem(customers),
        navItem(countries),
        { id: "audit", label: "Audit", to: "/audit", can: ({ has }) => has("audit.read") },
      ],
    })
    const router = memoryRouter("/countries")
    const { result } = renderHook(() => useNav(nav), { wrapper: layer(router, admin) })
    expect(result.current.router).toBe(router)
    expect(result.current.current?.id).toBe("countries")
    expect(result.current.items.map((item) => item.id)).toContain("audit")
    act(() => {
      expect(result.current.navigate("customers")).toEqual(allowed)
    })
    await waitFor(() => expect(result.current.location.pathname).toBe("/customers"))
  })

  test("useDocumentTitle and useIdleHold take { enabled }", () => {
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
    hold.unmount()
  })

  test("useActionDialog takes the target second, and onSuccess gets the success message", async () => {
    const { customers, customerService } = backoffice()
    const [row] = customerService.rows()
    const seen: unknown[] = []
    const rename = defineAction(customers, {
      id: "customers.rename",
      label: "Rename",
      success: "Renamed.",
      run: (target) => {
        seen.push(target)
        return Promise.resolve("ok")
      },
    })
    const onSuccess = vi.fn()
    const { result } = renderHook(() => useActionDialog(rename, { on: row!, onSuccess }), { wrapper: layer() })
    expect(result.current.decision).toEqual(allowed)
    await act(() => result.current.run())
    expect(seen).toEqual([row])
    expect(onSuccess).toHaveBeenCalledWith("ok", "Renamed.")
  })

  test("useWorkflow lists the steps the row may take", () => {
    const { customers, customerService } = backoffice()
    const [row] = customerService.rows()
    const workflow = defineWorkflow({ resource: customers, field: "status", states: customerStatus })
    const { result } = renderHook(() => useWorkflow(workflow, row), { wrapper: layer() })
    expect(result.current.steps.length).toBeGreaterThan(0)
  })

  test("useWorkflow's run resolves a refusal as useAction's run does, never rejecting", async () => {
    const { customers, customerService } = backoffice()
    const [row] = customerService.rows()
    const workflow = defineWorkflow({ resource: customers, field: "status", states: customerStatus })
    const { result } = renderHook(() => useWorkflow(workflow, row), { wrapper: layer() })
    const state = result.current.state!
    await expect(result.current.run(state)).resolves.toMatchObject({ ok: false, reason: "denied" })
    expectTypeOf(result.current.steps[0]!.id).toEqualTypeOf<CustomerStatus>()
    expectTypeOf(result.current.steps[0]!.to).toEqualTypeOf<CustomerStatus>()
    // @ts-expect-error a transition the workflow doesn't have
    expect(() => result.current.run("nowhere")).toBeTypeOf("function")
  })

  test("usePermission answers whether the signed-in person holds a permission", () => {
    const { result } = renderHook(
      () => ({ issue: usePermission("invoices.issue"), void: usePermission("invoices.void") }),
      { wrapper: layer(memoryRouter(), { name: "Ana", permissions: ["invoices.issue"] }) },
    )
    expect(result.current).toEqual({ issue: true, void: false })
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
  })
})
