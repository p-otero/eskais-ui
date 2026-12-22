import { renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { describe, expect, test, vi } from "vitest"

import type { CallContext } from "../../src/index.ts"
import { defineApp } from "../../src/index.ts"
import { DataLayer, useResource, useResourceCount, useResourceList, useResourceOptions } from "../../src/react/index.ts"
import { backoffice } from "../fixtures.ts"

type Me = { id: number; permissions: readonly string[] }

function who(context: CallContext | undefined) {
  const user: unknown = context?.session?.user
  return typeof user === "object" && user !== null && "id" in user ? String(user.id) : "nobody"
}

function counted() {
  const office = backoffice({ count: 5 })
  const { customerService } = office
  const calls: string[] = []
  const list = customerService.list.bind(customerService)
  const get = customerService.get.bind(customerService)
  const count = customerService.count?.bind(customerService)
  vi.spyOn(customerService, "list").mockImplementation((query, context) => {
    calls.push(`list as ${who(context)}`)
    return list(query, context)
  })
  vi.spyOn(customerService, "get").mockImplementation((id, context) => {
    calls.push(`get as ${who(context)}`)
    return get(id, context)
  })
  if (count)
    vi.spyOn(customerService, "count").mockImplementation((filter, context) => {
      calls.push(`count as ${who(context)}`)
      return count(filter, context)
    })
  return { ...office, calls }
}

function readers(office: ReturnType<typeof counted>) {
  const { customers } = office
  return () => ({
    list: useResourceList(customers),
    record: useResource(customers, 1),
    count: useResourceCount(customers, {}),
    options: useResourceOptions(customers),
  })
}

async function settled(result: { current: ReturnType<ReturnType<typeof readers>> }) {
  await waitFor(() => {
    expect(result.current.list.rows.length).toBeGreaterThan(0)
    expect(result.current.record.row).toBeDefined()
    expect(result.current.count.count).toBe(5)
    expect(result.current.options.options.length).toBeGreaterThan(0)
  })
}

const asked = (calls: readonly string[]) => calls.map((call) => call.replace(/ as .*$/, "")).toSorted()

describe("reads under a DataLayer whose app reads me()", () => {
  test("given the user, read at once and never ask me()", async () => {
    const office = counted()
    const me = vi.fn(() => Promise.resolve<Me>({ id: 1, permissions: [] }))
    const app = defineApp({ resources: [office.customers], me })
    const wrapper = ({ children }: { children: ReactNode }) => (
      <DataLayer app={app} user={{ id: 9, permissions: [] }}>
        {children}
      </DataLayer>
    )
    const { result } = renderHook(readers(office), { wrapper })
    await settled(result)
    expect(me).not.toHaveBeenCalled()
    expect(asked(office.calls)).toEqual(["count", "get", "list", "list"])
    expect(office.calls.every((call) => call.endsWith("as 9"))).toBe(true)
  })

  test("wait for it and ask the server once per read, as the person", async () => {
    const office = counted()
    const answer = Promise.withResolvers<Me>()
    const app = defineApp({ resources: [office.customers], me: () => answer.promise })
    const wrapper = ({ children }: { children: ReactNode }) => <DataLayer app={app}>{children}</DataLayer>
    const { result } = renderHook(readers(office), { wrapper })
    await new Promise((done) => setTimeout(done, 50))
    expect(office.calls).toEqual([])
    answer.resolve({ id: 7, permissions: [] })
    await settled(result)
    expect(asked(office.calls)).toEqual(["count", "get", "list", "list"])
    expect(office.calls.every((call) => call.endsWith("as 7"))).toBe(true)
  })

  test("when me() fails, read as nobody, each once", async () => {
    const office = counted()
    const answer = Promise.withResolvers<Me>()
    const app = defineApp({ resources: [office.customers], me: () => answer.promise })
    const wrapper = ({ children }: { children: ReactNode }) => <DataLayer app={app}>{children}</DataLayer>
    const { result } = renderHook(readers(office), { wrapper })
    await new Promise((done) => setTimeout(done, 50))
    expect(office.calls).toEqual([])
    answer.reject(new Error("offline"))
    await waitFor(() => {
      expect(result.current.list.error).toBeDefined()
      expect(result.current.record.row).toBeDefined()
    })
    expect(office.calls.length).toBeGreaterThan(0)
    expect(office.calls.every((call) => call.endsWith("as nobody"))).toBe(true)
    expect(new Set(office.calls).size).toBe(office.calls.length)
  })
})
