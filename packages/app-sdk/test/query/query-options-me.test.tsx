import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query"
import { renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { describe, expect, test } from "vitest"

import { defineApp, defineQuery, SessionStatus, type CallContext } from "../../src/index.ts"
import { queryOptionsOf } from "../../src/query/index.ts"
import { DataLayer, useMe, useSession } from "../../src/react/index.ts"

type Me = { id: number; permissions: readonly string[] }

function who(context: CallContext) {
  const user: unknown = context.session?.user
  return typeof user === "object" && user !== null && "id" in user ? String(user.id) : "nobody"
}

function setup() {
  const reads: string[] = []
  const revenue = defineQuery({
    key: ["stats", "revenue"],
    read: (context) => {
      reads.push(who(context))
      return Promise.resolve(1200)
    },
  })
  const answer = Promise.withResolvers<Me>()
  const app = defineApp({ me: () => answer.promise })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <DataLayer app={app} client={client} tenant="north">
        {children}
      </DataLayer>
    </QueryClientProvider>
  )
  return { reads, revenue, answer, app, wrapper }
}

describe("queryOptionsOf under a DataLayer that reads me()", () => {
  test("waiting for useMe() reads the figure once, as the person, in the layer's tenant", async () => {
    const { reads, revenue, answer, app, wrapper } = setup()
    const { result } = renderHook(
      () => {
        const session = useSession<Me>()
        const me = app.as(session?.user ?? null, { tenant: session?.tenant })
        const known = useMe().status === SessionStatus.answered
        return useQuery({ ...queryOptionsOf(revenue, { me }), enabled: known })
      },
      { wrapper },
    )
    await new Promise((done) => setTimeout(done, 30))
    expect(reads).toEqual([])
    answer.resolve({ id: 7, permissions: [] })
    await waitFor(() => expect(result.current.data).toBe(1200))
    expect(reads).toEqual(["7"])
    expect(result.current).toMatchObject({ data: 1200 })
  })
})
