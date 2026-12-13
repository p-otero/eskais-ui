import { QueryClient } from "@tanstack/react-query"
import { act, renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { describe, expect, test } from "vitest"
import { z } from "zod"

import {
  createSession,
  defineResource,
  isPagePosition,
  isRecord,
  PagePositionKind,
  sessionScope,
  TotalKind,
  ValueType,
  type ResourceService,
  type Session,
} from "../../src/index.ts"
import { DataLayer, useResourceFeed, useResourceList, useSession } from "../../src/react/index.ts"
import { spanish } from "../fixtures/locales.ts"

const note = z.object({ id: z.string(), owner: z.string(), text: z.string() })
type Note = z.infer<typeof note>

function userOf(session: Session | undefined) {
  return isRecord(session?.user) && typeof session.user.id === ValueType.string ? String(session.user.id) : "nobody"
}

const notesOf = (owner: string) =>
  Array.from({ length: 12 }, (_, index) => ({
    id: `${owner}-${String(index)}`,
    owner,
    text: `${owner} ${String(index)}`,
  }))

const unused = () => Promise.reject(new Error("read only"))

function notesService(position: PagePositionKind = PagePositionKind.cursor): ResourceService<Note, string> {
  return {
    capabilities: { position, total: TotalKind.none },
    list: (query, context) => {
      const all = notesOf(userOf(context.session))
      const start = isPagePosition(query.position)
        ? (query.position.page - 1) * query.size
        : Number(query.position.cursor ?? 0)
      const items = all.slice(start, start + query.size)
      const next = start + query.size
      return Promise.resolve(
        isPagePosition(query.position)
          ? { items, hasMore: next < all.length }
          : { items, nextCursor: next < all.length ? String(next) : null },
      )
    },
    get: unused,
    create: unused,
    update: unused,
    remove: unused,
  }
}

function signedIn(id: string) {
  return createSession({ user: { id } })
}

function layer() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  function wrapperFor(session: Session) {
    return function wrapper({ children }: { children: ReactNode }) {
      return (
        <DataLayer locale={spanish} client={client} session={session}>
          {children}
        </DataLayer>
      )
    }
  }
  return { client, wrapperFor }
}

describe("useResourceFeed", () => {
  test("reads page after page by cursor, each row once, until there's none", async () => {
    const notes = defineResource<Note>()({ key: "notes", schema: note, service: notesService() })
    const { wrapperFor } = layer()
    const { result } = renderHook(() => useResourceFeed(notes, { size: 5 }), { wrapper: wrapperFor(signedIn("ana")) })
    await waitFor(() => expect(result.current.rows).toHaveLength(5))
    expect(result.current.hasMore).toBe(true)
    act(() => result.current.loadMore())
    await waitFor(() => expect(result.current.rows).toHaveLength(10))
    act(() => result.current.loadMore())
    await waitFor(() => expect(result.current.rows).toHaveLength(12))
    expect(result.current.hasMore).toBe(false)
    expect(new Set(result.current.rows.map((row) => row.id)).size).toBe(12)
  })

  test("reads by page number when the service pages", async () => {
    const notes = defineResource<Note>()({
      key: "paged-notes",
      schema: note,
      service: notesService(PagePositionKind.page),
    })
    const { wrapperFor } = layer()
    const { result } = renderHook(() => useResourceFeed(notes, { size: 8 }), { wrapper: wrapperFor(signedIn("ana")) })
    await waitFor(() => expect(result.current.rows).toHaveLength(8))
    act(() => result.current.loadMore())
    await waitFor(() => expect(result.current.rows).toHaveLength(12))
    expect(result.current.hasMore).toBe(false)
  })

  test("switching user never shows the previous user's rows", async () => {
    const notes = defineResource<Note>()({ key: "private-notes", schema: note, service: notesService() })
    const { wrapperFor } = layer()
    let session = signedIn("ana")
    const seen: string[][] = []
    const { result, rerender } = renderHook(
      () => {
        const feed = useResourceFeed(notes, { size: 5 })
        const list = useResourceList(notes)
        seen.push([...feed.rows, ...list.rows].map((row) => `${userOf(session)}:${row.owner}`))
        return { feed, list }
      },
      { wrapper: ({ children }) => wrapperFor(session)({ children }) },
    )
    await waitFor(() => expect(result.current.feed.rows).toHaveLength(5))
    await waitFor(() => expect(result.current.list.rows).toHaveLength(12))
    session = signedIn("luis")
    rerender()
    await waitFor(() => expect(result.current.feed.rows.map((row) => row.owner)).toEqual(Array(5).fill("luis")))
    await waitFor(() => expect(result.current.list.rows.every((row) => row.owner === "luis")).toBe(true))
    const leaks = seen.flat().filter((entry) => {
      const [viewer, owner] = entry.split(":")
      return viewer !== owner
    })
    expect(leaks).toEqual([])
  })

  test("a session that reports its own change switches user without a new object", async () => {
    const notes = defineResource<Note>()({ key: "live-notes", schema: note, service: notesService() })
    const { wrapperFor } = layer()
    let user = { id: "ana" }
    const listeners = new Set<() => void>()
    const live: Session & { claims: { role: string } } = {
      get user() {
        return user
      },
      can: () => true,
      claims: { role: "admin" },
      subscribe(listener) {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
    }
    const wrapper = wrapperFor(live)
    const { result } = renderHook(() => ({ list: useResourceList(notes), session: useSession() }), { wrapper })
    await waitFor(() => expect(result.current.list.rows.every((row) => row.owner === "ana")).toBe(true))
    expect(result.current.session).toBe(live)

    act(() => {
      user = { id: "luis" }
      for (const listener of listeners) listener()
    })
    expect(userOf(result.current.session)).toBe("luis")
    expect(result.current.session).toMatchObject({ claims: { role: "admin" } })
    await waitFor(() => expect(result.current.list.rows.every((row) => row.owner === "luis")).toBe(true))
    expect(result.current.list.rows.length).toBeGreaterThan(0)
  })

  test("the session's scope reads its tenant and user", () => {
    expect(sessionScope(createSession({ user: { id: 7 }, tenant: "acme" }))).toEqual(["acme", "7"])
    expect(sessionScope(createSession({ user: { email: "ana@example.com" } }))).toEqual([null, "ana@example.com"])
    expect(sessionScope(createSession({ user: null }))).toEqual([null, null])
    expect(sessionScope(undefined)).toEqual([null, null])
  })
})
