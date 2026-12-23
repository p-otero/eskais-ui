import { QueryClient } from "@tanstack/react-query"
import { renderHook } from "@testing-library/react"
import type { ReactNode } from "react"
import { describe, expect, expectTypeOf, test } from "vitest"

import { backendSession, createBackendClient } from "../../src/entry/auth.ts"
import { defineApp, type Session } from "../../src/index.ts"
import { DataLayer } from "../../src/react/index.ts"
import { useSession } from "../../src/react/data-layer.tsx"

type User = { id: string; name: string }

const user: User = { id: "u1", name: "Ana" }
const account = backendSession<User>({
  backend: createBackendClient({ fetch: () => Promise.resolve(Response.json({ user })) }),
})

function wrapper({ children }: { children: ReactNode }) {
  return (
    <DataLayer client={new QueryClient()} app={defineApp()} user={user}>
      {children}
    </DataLayer>
  )
}

describe("useSession", () => {
  test("types the user by the account it came from, or by the type given", () => {
    const { result } = renderHook(
      () => ({ byAccount: useSession(account), byType: useSession<User>(), untyped: useSession() }),
      { wrapper },
    )
    expectTypeOf(result.current.byAccount).toEqualTypeOf<Session<User> | undefined>()
    expectTypeOf(result.current.byType).toEqualTypeOf<Session<User> | undefined>()
    expectTypeOf(result.current.untyped).toEqualTypeOf<Session | undefined>()
    expect(result.current.byAccount?.user?.name).toBe("Ana")
    expect(result.current.byType?.user).toBe(user)
    expect(result.current.untyped).toBe(result.current.byType)
  })
})
