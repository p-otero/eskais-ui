// Spec: @vitest-environment node

import { QueryClient } from "@tanstack/react-query"
import { describe, expect, test } from "vitest"
import { z } from "zod"

import {
  ActionTargetKind,
  createControllerScope,
  createSession,
  defineAction,
  defineResource,
  isPagePosition,
  memoryService,
  refuse,
  ResourceAction,
  type HistoryQuery,
  type HistorySource,
} from "../../src/index.ts"
import {
  createActionDialog,
  createActionPreview,
  createResourceCount,
  createResourceHistory,
  createResourceOptions,
} from "../../src/react/index.ts"
import { backoffice, CustomerStatus } from "../fixtures.ts"

const noteSchema = z.object({ id: z.number(), text: z.string() })
type Note = z.infer<typeof noteSchema>

describe("createResourceCount, createResourceHistory, createResourceOptions, createActionDialog and createActionPreview in pure Node", () => {
  test("createResourceCount reads filtered counts and custom read endpoints with zero DOM", async () => {
    expect(typeof document).toBe("undefined")
    const { customers } = backoffice({ count: 9 })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const scope = createControllerScope()

    const activeCount = createResourceCount(customers, { status: CustomerStatus.active }, { client, scope })
    const customCount = createResourceCount(
      customers,
      {},
      {
        client,
        scope,
        read: { key: "new-since", count: () => Promise.resolve(42) },
      },
    )
    await scope.settled()

    expect(activeCount.getState().count).toBeGreaterThan(0)
    expect(customCount.getState().count).toBe(42)
    scope.dispose()
  })

  test("createResourceHistory paginates revisions, diffs snapshots, and checks history permissions", async () => {
    const snapshots: Note[] = Array.from({ length: 4 }, (_, index) => ({ id: 1, text: `v${String(4 - index)}` }))
    const source: HistorySource<Note, number> = {
      list: (_id: number, query: HistoryQuery) => {
        const page = isPagePosition(query.position) ? query.position.page : 1
        const start = (page - 1) * query.size
        const items = snapshots
          .slice(start, start + query.size)
          .map((snapshot, index) => ({ id: 4 - start - index, at: Date.UTC(2026, 11, 10 - start - index), snapshot }))
        return Promise.resolve({ items, total: snapshots.length })
      },
    }
    const notes = defineResource<Note>()({
      key: "node-history-notes",
      schema: noteSchema,
      service: memoryService(noteSchema, { rows: [{ id: 1, text: "v4" }] }),
      audit: { history: source },
    })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const scope = createControllerScope()
    const admin = createSession({ user: { id: 1 }, can: () => true })
    const denied = createSession({
      user: { id: 2 },
      can: (op) => op !== ResourceAction.history || refuse("Audit restricted"),
    })

    const ctrl = createResourceHistory(notes, 1, { client, size: 2, session: admin, scope })
    await ctrl.settled()
    expect(ctrl.getState().entries.map((entry) => entry.id)).toEqual(["4"])
    expect(ctrl.getState().hasMore).toBe(true)

    ctrl.loadMore()
    await ctrl.settled()
    expect(ctrl.getState().entries.map((entry) => entry.id)).toEqual(["4", "3", "2", "1"])
    expect(ctrl.getState().hasMore).toBe(false)

    const blocked = createResourceHistory(notes, 1, { client, session: denied })
    expect(blocked.getState().allowed).toEqual(refuse("Audit restricted"))
    expect(blocked.getState().isLoading).toBe(false)
    blocked.dispose()
    scope.dispose()
  })

  test("createResourceOptions loads options with custom value/label mappers and truncation flag", async () => {
    const { countries } = backoffice()
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const scope = createControllerScope()

    const ctrl = createResourceOptions(countries, {
      client,
      scope,
      limit: 2,
      label: (row) => `${row.code}: ${row.name}`,
      value: (row) => row.code,
    })
    await ctrl.settled()

    const snap = ctrl.getState()
    expect(snap.options).toHaveLength(2)
    expect(snap.options[0]?.label).toContain(":")
    expect(snap.truncated).toBe(true)
    scope.dispose()
  })

  test("createActionDialog manages open state, keeps dialog open on error, closes on success and resets", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const scope = createControllerScope()
    let shouldFail = true
    const messages: (string | undefined)[] = []

    const run = defineAction<unknown, { name: string }, { ok: true }>({
      id: "node.dialog-action",
      input: z.object({ name: z.string() }),
      run: () => (shouldFail ? Promise.reject(new Error("boom")) : Promise.resolve({ ok: true })),
      success: "Saved!",
    })

    const dialog = createActionDialog(run, {
      client,
      scope,
      onSuccess: (_result, message) => messages.push(message),
    })

    dialog.setOpen(true)
    expect(dialog.getState().open).toBe(true)

    const failed = await dialog.submit({ name: "a" })
    expect(failed).toBeUndefined()
    expect(dialog.getState().open).toBe(true)
    expect(dialog.getState().error).toBeDefined()

    dialog.setOpen(false)
    expect(dialog.getState().error).toBeUndefined()

    dialog.setOpen(true)
    shouldFail = false
    const succeeded = await dialog.submit({ name: "a" })
    expect(succeeded).toEqual({ ok: true })
    expect(dialog.getState().open).toBe(false)
    expect(messages).toEqual(["Saved!"])
    scope.dispose()
  })

  test("createActionPreview loads dry-run preview without committing and respects enabled flag", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const scope = createControllerScope()
    const archive = defineAction({
      id: "node.archive-preview",
      run: () => Promise.resolve(),
      preview: () => Promise.resolve({ summary: "3 items will be archived", count: 3 }),
    })

    const off = createActionPreview(archive, { kind: ActionTargetKind.none }, { client, enabled: false, scope })
    expect(off.getState().preview).toBeUndefined()
    expect(off.getState().isLoading).toBe(false)

    const on = createActionPreview(archive, { kind: ActionTargetKind.none }, { client, enabled: true, scope })
    await on.settled()
    expect(on.getState().preview).toMatchObject({ summary: "3 items will be archived", count: 3 })
    scope.dispose()
  })
})
