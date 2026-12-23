// Spec: @vitest-environment node

import { QueryClient } from "@tanstack/react-query"
import { describe, expect, test } from "vitest"
import { z } from "zod"

import { createControllerScope } from "../../src/controller/controller.ts"
import { createSession, data, defineAction, defineResource, memoryService, textField } from "../../src/index.ts"
import { isPagePosition } from "../../src/entry/blocks.ts"
import { type HistoryQuery, type HistorySource } from "../../src/entry/history.ts"
import { createActionDialog } from "../../src/react/action-dialog-controller.ts"
import { createResourceCount } from "../../src/react/count-controller.ts"
import { createResourceHistory } from "../../src/react/history-controller.ts"
import { createResourceOptions } from "../../src/react/options-controller.ts"
import { backoffice, CustomerStatus } from "../fixtures.ts"
import { denial, denied } from "../decisions.ts"

const noteSchema = z.object({ id: z.number(), text: z.string() })
type Note = z.infer<typeof noteSchema>

describe("createResourceCount, createResourceHistory, createResourceOptions, and createActionDialog in pure Node", () => {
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
    const notes = defineResource("node-history-notes", {
      one: "Note",
      other: "Notes",
      service: memoryService(noteSchema, { rows: [{ id: 1, text: "v4" }] }),
      title: (row) => row.text,
      fields: {
        id: data(z.number()),
        text: textField(),
      },
      can: { history: ({ has }) => has("notes.audit") || denial("Audit restricted") },
      audit: { history: source },
    })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const scope = createControllerScope()
    const admin = createSession({ user: { id: 1 }, permissions: ["notes.audit"] })
    const reader = createSession({ user: { id: 2 } })

    const ctrl = createResourceHistory(notes, 1, { client, size: 2, session: admin, scope })
    await ctrl.settled()
    expect(ctrl.getState().entries.map((entry) => entry.id)).toEqual(["4"])
    expect(ctrl.getState().hasMore).toBe(true)

    ctrl.loadMore()
    await ctrl.settled()
    expect(ctrl.getState().entries.map((entry) => entry.id)).toEqual(["4", "3", "2", "1"])
    expect(ctrl.getState().hasMore).toBe(false)

    const blocked = createResourceHistory(notes, 1, { client, session: reader })
    expect(blocked.getState().decision).toEqual(denied("Audit restricted"))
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

    const run = defineAction({
      id: "node.dialog-action",
      input: {
        name: textField(),
      },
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

    const failed = await dialog.run({ name: "a" })
    expect(failed.ok).toBe(false)
    expect(dialog.getState().open).toBe(true)
    expect(dialog.getState().error).toBeDefined()

    dialog.setOpen(false)
    expect(dialog.getState().error).toBeUndefined()

    dialog.setOpen(true)
    shouldFail = false
    const succeeded = await dialog.run({ name: "a" })
    expect(succeeded).toEqual({ ok: true, value: { ok: true } })
    expect(dialog.getState().open).toBe(false)
    expect(messages).toEqual(["Saved!"])
    scope.dispose()
  })
})
