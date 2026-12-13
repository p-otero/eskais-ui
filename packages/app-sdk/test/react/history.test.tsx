import { QueryClient } from "@tanstack/react-query"
import { act, renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { describe, expect, test, vi } from "vitest"
import { z } from "zod"

import {
  createSession,
  defineResource,
  isPagePosition,
  memoryService,
  refuse,
  ResourceAction,
  type HistoryQuery,
  type HistorySource,
  type Session,
} from "../../src/index.ts"
import { DataLayer, useResourceHistory } from "../../src/react/index.ts"
import { spanish } from "../fixtures/locales.ts"

const note = z.object({ id: z.number(), text: z.string() })
type Note = z.infer<typeof note>

const snapshots: Note[] = Array.from({ length: 5 }, (_, index) => ({ id: 1, text: `v${String(5 - index)}` }))

const source: HistorySource<Note, number> = {
  list: (_id: number, query: HistoryQuery) => {
    const page = isPagePosition(query.position) ? query.position.page : 1
    const start = (page - 1) * query.size
    const items = snapshots
      .slice(start, start + query.size)
      .map((snapshot, index) => ({ id: 5 - start - index, at: Date.UTC(2026, 11, 10 - start - index), snapshot }))
    return Promise.resolve({ items, total: snapshots.length })
  },
}

function notesWith(history?: HistorySource<Note, number>) {
  return defineResource<Note>()({
    key: `history-notes-${String(Math.random())}`,
    schema: note,
    service: memoryService(note, { rows: [{ id: 1, text: "v5" }] }),
    audit: history ? { history } : {},
  })
}

function wrapperFor(session: Session) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return function wrapper({ children }: { children: ReactNode }) {
    return (
      <DataLayer locale={spanish} client={client} session={session}>
        {children}
      </DataLayer>
    )
  }
}

describe("useResourceHistory", () => {
  test("reads page after page; the oldest snapshot of a page waits for the next one to diff against", async () => {
    const notes = notesWith(source)
    const { result } = renderHook(() => useResourceHistory(notes, 1, { size: 2 }), {
      wrapper: wrapperFor(createSession({ user: null })),
    })
    await waitFor(() => expect(result.current.entries.map((entry) => entry.id)).toEqual(["5"]))
    expect(result.current.allowed).toBe(true)
    expect(result.current.entries[0]?.changes).toEqual([{ path: "text", before: "v4", after: "v5", hidden: false }])
    act(() => result.current.loadMore())
    await waitFor(() => expect(result.current.entries.map((entry) => entry.id)).toEqual(["5", "4", "3"]))
    act(() => result.current.loadMore())
    await waitFor(() => expect(result.current.hasMore).toBe(false))
    expect(result.current.entries.map((entry) => [entry.id, entry.kind])).toEqual([
      ["5", "updated"],
      ["4", "updated"],
      ["3", "updated"],
      ["2", "updated"],
      ["1", "created"],
    ])
  })

  test("a refused session reads nothing and gets the reason; no history is refused too", () => {
    const list = vi.fn(source.list)
    const notes = notesWith({ list })
    const session = createSession({
      user: null,
      can: (use) => (use === ResourceAction.history ? refuse("solo auditores") : true),
    })
    const { result } = renderHook(() => useResourceHistory(notes, 1), { wrapper: wrapperFor(session) })
    expect(result.current.allowed).toEqual({ allowed: false, reason: "solo auditores" })
    expect(result.current.isLoading).toBe(false)
    expect(list).not.toHaveBeenCalled()
    const bare = renderHook(() => useResourceHistory(notesWith(), 1), {
      wrapper: wrapperFor(createSession({ user: null })),
    })
    expect(bare.result.current.allowed).toEqual({ allowed: false, reason: "este recurso no guarda historial" })
  })
})
