import { QueryClient } from "@tanstack/react-query"
import { act, renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { describe, expect, test, vi } from "vitest"
import { z } from "zod"

import { data, defineApp, defineResource, memoryService, textField } from "../../src/index.ts"
import { isPagePosition } from "../../src/entry/blocks.ts"
import { type HistoryQuery, type HistorySource } from "../../src/entry/history.ts"
import { DataLayer } from "../../src/react/index.ts"
import { useResourceHistory } from "../../src/react/entry/history.ts"
import { spanish } from "../fixtures/locales.ts"
import { allowed, denial, denied } from "../decisions.ts"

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
  return defineResource(`history-notes-${String(Math.random())}`, {
    one: "Note",
    other: "Notes",
    service: memoryService(note, { rows: [{ id: 1, text: "v5" }] }),
    title: (row) => row.text,
    fields: {
      id: data(z.number()),
      text: textField(),
    },
    can: { history: ({ has }) => has("notes.audit") || denial("solo auditores") },
    audit: history ? { history } : {},
  })
}

const auditor = { id: 1, permissions: ["notes.audit"] }

function wrapperFor(user: unknown) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return function wrapper({ children }: { children: ReactNode }) {
    return (
      <DataLayer locale={spanish} client={client} app={defineApp()} user={user}>
        {children}
      </DataLayer>
    )
  }
}

describe("useResourceHistory", () => {
  test("reads page after page; the oldest snapshot of a page waits for the next one to diff against", async () => {
    const notes = notesWith(source)
    const { result } = renderHook(() => useResourceHistory(notes, 1, { size: 2 }), {
      wrapper: wrapperFor(auditor),
    })
    await waitFor(() => expect(result.current.entries.map((entry) => entry.id)).toEqual(["5"]))
    expect(result.current.decision).toEqual(allowed)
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
    const { result } = renderHook(() => useResourceHistory(notes, 1), { wrapper: wrapperFor({ id: 2 }) })
    expect(result.current.decision).toEqual(denied("solo auditores"))
    expect(result.current.isLoading).toBe(false)
    expect(list).not.toHaveBeenCalled()
    const bare = renderHook(() => useResourceHistory(notesWith(), 1), {
      wrapper: wrapperFor(auditor),
    })
    expect(bare.result.current.decision).toEqual(denied("este recurso no guarda historial"))
  })
})
