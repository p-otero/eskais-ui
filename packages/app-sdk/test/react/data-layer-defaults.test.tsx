import { useQuery } from "@tanstack/react-query"
import { renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { afterEach, expect, test, vi } from "vitest"

import { ServiceErrorKind } from "../../src/core/constants.ts"
import { serviceError, ServiceFailure } from "../../src/core/service-error.ts"
import { data, defineApp, defineResource, restService, type MeContext, type Session } from "../../src/index.ts"
import { DataLayer, useDataLayer } from "../../src/react/index.ts"
import { z } from "zod"

const layer = ({ children }: { children: ReactNode }) => <DataLayer preferences="backoffice">{children}</DataLayer>

afterEach(() => {
  localStorage.clear()
})

test("a name for preferences keeps them in localStorage under it, with no store to build", async () => {
  const { result } = renderHook(() => useDataLayer(), { wrapper: layer })
  await result.current.preferences?.set("columns", ["name"])
  expect(localStorage.getItem("backoffice:columns")).toBe(JSON.stringify(["name"]))
})

test("its own client doesn't retry a read that fails the same way again, and retries one that may not", async () => {
  let notFound = 0
  let unavailable = 0
  const { result } = renderHook(
    () => [
      useQuery({
        queryKey: ["missing"],
        queryFn: () => {
          notFound += 1
          return Promise.reject(new ServiceFailure(serviceError(ServiceErrorKind.notFound, "Gone.")))
        },
        retryDelay: 0,
      }),
      useQuery({
        queryKey: ["down"],
        queryFn: () => {
          unavailable += 1
          return Promise.reject(new ServiceFailure(serviceError(ServiceErrorKind.server, "Down.", { status: 503 })))
        },
        retryDelay: 0,
      }),
    ],
    { wrapper: layer },
  )
  await waitFor(() => {
    expect(result.current.every((query) => query.isError)).toBe(true)
  })
  expect([notFound, unavailable]).toEqual([1, 3])
})

test("the app's token goes as Authorization: Bearer from every REST service and me, and a server's request gives its own", async () => {
  const sent: (string | null)[] = []
  const fetch = (_url: RequestInfo | URL, init?: RequestInit) => {
    sent.push(new Headers(init?.headers).get("authorization"))
    return Promise.resolve(Response.json({ id: 1 }))
  }
  type Row = { id: number }
  const rows = defineResource<Row>()("rows", {
    one: "Row",
    other: "Rows",
    service: restService<Row, number>("/api/rows", { fetch }),
    title: (row) => String(row.id),
    fields: {
      id: data(z.number()),
    },
  })
  let tokens = 0
  const token = () => Promise.resolve(`app-token-${String(++tokens)}`)
  const me = vi.fn(({ token: given }: MeContext) =>
    Promise.resolve<{ id: string; given?: string | undefined }>({ id: "u1", given }),
  )
  const app = defineApp({ resources: [rows], token, me })
  const read = (session: Session | undefined) => rows.service.get(1, { session, signal: new AbortController().signal })
  const byLayer = renderHook(() => useDataLayer(), {
    wrapper: ({ children }: { children: ReactNode }) => <DataLayer app={app}>{children}</DataLayer>,
  })
  await waitFor(() => {
    expect(byLayer.result.current.session?.user ?? null).not.toBeNull()
  })
  expect(me).toHaveBeenCalledWith({ token: "app-token-1" })
  const first = byLayer.result.current.session
  byLayer.rerender()
  expect(byLayer.result.current.session).toBe(first)
  await read(first)
  await read(app.as({ id: "u3" }, { token: () => Promise.resolve("request-token") }))
  expect(sent).toEqual(["Bearer app-token-2", "Bearer request-token"])
})
