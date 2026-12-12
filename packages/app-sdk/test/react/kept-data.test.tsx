import { QueryClient } from "@tanstack/react-query"
import { renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { describe, expect, test } from "vitest"

import { createSession, dataLabelsEn, defineResource, memoryService, type Session } from "../../src/index.ts"
import { DataLayer, useResourceList } from "../../src/react/index.ts"
import { keptData } from "../../src/react/kept-data.ts"
import { backoffice, country, type Country } from "../fixtures.ts"

const keyed = (...queryKey: unknown[]) => ({ queryKey })
const ana = createSession({ user: { id: 1, name: "Ana" } })
const leo = createSession({ user: { id: 2, name: "Leo" } })

describe("the rows a list keeps while the next ones load", () => {
  test("stay for another page of the same list and session only", () => {
    const keep = keptData(["app", "orders"], [["t1", "ana"]])
    expect(keep("rows", keyed("app", "orders", { page: 1 }, ["t1", "ana"]))).toBe("rows")
    expect(keep("rows", keyed("app", "orders", { page: 1 }, ["t1", "leo"]))).toBeUndefined()
    expect(keep("rows", keyed("app", "orders", { page: 1 }, ["t2", "ana"]))).toBeUndefined()
    expect(keep("rows", keyed("app", "customers", { page: 1 }, ["t1", "ana"]))).toBeUndefined()
    expect(keep("rows", undefined)).toBeUndefined()
  })

  test("leave when the user changes or the hook reads another resource", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const here = backoffice().countries
    const elsewhere = defineResource<Country>()({
      key: "elsewhere",
      schema: country,
      service: memoryService(country, { count: 3 }),
    })
    let session: Session = ana
    const wrapper = ({ children }: { children: ReactNode }) => (
      <DataLayer client={client} session={session} labels={dataLabelsEn}>
        {children}
      </DataLayer>
    )
    const list = renderHook(({ moved }: { moved: boolean }) => useResourceList(moved ? elsewhere : here).rows, {
      wrapper,
      initialProps: { moved: false },
    })
    await waitFor(() => {
      expect(list.result.current.length).toBeGreaterThan(0)
    })

    session = leo
    list.rerender({ moved: false })
    expect(list.result.current).toEqual([])
    await waitFor(() => {
      expect(list.result.current.length).toBeGreaterThan(0)
    })

    list.rerender({ moved: true })
    expect(list.result.current).toEqual([])
  })
})
