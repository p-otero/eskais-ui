import { describe, expect, test } from "vitest"

import { migrateBulk } from "../../src/cli/migrate-bulk.ts"

const imports = 'import { ActionScope, defineAction } from "@eskais/app-sdk"\n'
const migrated = (code: string) => migrateBulk(imports + code)
const messages = (code: string) => migrated(code).notes.map((found) => found.message)

describe("migrateBulk", () => {
  test("rewrites a run over rows that answers nothing to defineBulkAction's batch", () => {
    const { source, notes } = migrated(
      'defineAction(orders, {\n  id: "cancel",\n  scope: [ActionScope.row, ActionScope.bulk],\n  run: async (rows) => {\n    await cancel(rows)\n  },\n})',
    )
    expect(source).toMatchInlineSnapshot(`
      "import { defineBulkAction } from "@eskais/app-sdk"
      defineBulkAction(orders, {
        id: "cancel",
        batch: async (rows) => {
          await cancel(rows)
        },
      })"
    `)
    expect(notes.map((found) => found.line)).toEqual([4])
  })

  test("rewrites a request to defineBulkAction and keeps the request", () => {
    expect(
      migrated(
        'defineAction(orders, { id: "close", scope: [ActionScope.row, ActionScope.bulk], request: { path: "{id}/close" } })',
      ).source,
    ).toMatchInlineSnapshot(`
      "import { defineBulkAction } from "@eskais/app-sdk"
      defineBulkAction(orders, { id: "close", request: { path: "{id}/close" } })"
    `)
  })

  test("a list of one scope becomes that scope", () => {
    expect(migrated('defineAction(orders, { id: "open", scope: [ActionScope.row], run })')).toMatchInlineSnapshot(`
      {
        "notes": [],
        "source": "import { ActionScope, defineAction } from "@eskais/app-sdk"
      defineAction(orders, { id: "open", scope: ActionScope.row, run })",
      }
    `)
  })

  test("leaves a note where the change isn't mechanical", () => {
    expect(
      messages(
        'defineAction(orders, { id: "a", scope: [ActionScope.row, ActionScope.bulk], run: (rows) => total(rows) })',
      )[0],
    ).toContain("answer")
    expect(messages('defineAction(orders, { id: "a", scope: [ActionScope.bulk], run })')[0]).toContain("alone is gone")
    expect(messages('defineAction(orders, { id: "a", scope: scopes, run })')[0]).toContain("never a list")
    expect(
      messages(
        'defineAction<Order>(orders, { id: "a", scope: [ActionScope.row, ActionScope.bulk], request: { path: "x" } })',
      )[0],
    ).toContain("type arguments")
    expect(
      messages(
        'defineAction(orders, { id: "a", scope: [ActionScope.row, ActionScope.bulk], request: { path: "x" }, undo: reopen })',
      ),
    ).toHaveLength(2)
  })

  test("a workflow transition on a selection says bulk: true", () => {
    const { source, notes } = migrated(
      'defineWorkflow(orders, { approve: { from: ["open"], to: "done", scope: [ActionScope.row, ActionScope.bulk] } })',
    )
    expect(source).toMatchInlineSnapshot(
      `"defineWorkflow(orders, { approve: { from: ["open"], to: "done", bulk: true } })"`,
    )
    expect(notes).toHaveLength(1)
  })

  test("leaves current code alone", () => {
    const current = 'defineAction(orders, { id: "a", scope: ActionScope.global, run })'
    expect(migrated(current)).toEqual({ source: imports + current, notes: [] })
  })
})
