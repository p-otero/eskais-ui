import { QueryClient } from "@tanstack/react-query"
import { renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { describe, expect, test } from "vitest"

import { localPreferences, memoryPreferences } from "../../src/entry/settings.ts"
import { memoryRouter } from "../../src/index.ts"
import { DataLayer, useView } from "../../src/react/index.ts"
import { backoffice } from "../fixtures.ts"
import { spanish } from "../fixtures/locales.ts"

describe("saved views in the browser", () => {
  test("load after the first render, and the view starts from the router's query", async () => {
    const { customers } = backoffice()
    localStorage.setItem(
      "app-sdk:views:customers",
      JSON.stringify([
        { id: "v1", label: "Bloqueados", resource: "customers", state: { filter: { status: "blocked" } } },
      ]),
    )
    const client = new QueryClient()
    const router = memoryRouter("/customers?page=3")
    const preferences = memoryPreferences()
    const wrapper = ({ children }: { children: ReactNode }) => (
      <DataLayer locale={spanish} client={client} router={router} preferences={preferences}>
        {children}
      </DataLayer>
    )
    const renders: number[] = []
    const { result } = renderHook(
      () => {
        const value = useView(customers)
        renders.push(value.views.length)
        return value
      },
      { wrapper },
    )
    expect(renders[0]).toBe(0)
    expect(result.current.state.page).toBe(3)
    await waitFor(() => expect(result.current.views.map((view) => view.id)).toEqual(["v1"]))
    localStorage.clear()
  })

  test("localPreferences touches storage only to read or write", () => {
    const touched: string[] = []
    const storage = {
      getItem: (key: string) => (touched.push(`get ${key}`), null),
      setItem: (key: string) => void touched.push(`set ${key}`),
    }
    const store = localPreferences("app", storage)
    expect(touched).toEqual([])
    store.get("x")
    void store.set("x", 1)
    expect(touched).toEqual(["get app:x", "set app:x"])
  })
})
