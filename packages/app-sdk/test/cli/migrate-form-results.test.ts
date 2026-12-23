import { describe, expect, test } from "vitest"

import { migrateFormResults } from "../../src/cli/migrate-form-results.ts"
import { migrateNames } from "../../src/cli/migrate-names.ts"

describe("migrateFormResults", () => {
  test("reads a 0.12 outcome comparison as ok and partial, and drops FormOutcome once nothing uses it", () => {
    const source = [
      'import { FormOutcome } from "@eskais/app-sdk"',
      "if (sent.outcome === FormOutcome.done) close()",
      "if (sent?.outcome !== FormOutcome.failed) keep()",
      "const open = result.current.outcome === FormOutcome.partial",
    ].join("\n")
    const { source: migrated, notes } = migrateFormResults(source)
    expect(migrated).toBe(
      [
        "if ((sent.ok && sent.partial === undefined)) close()",
        "if ((sent?.ok !== false || sent?.partial !== undefined)) keep()",
        "const open = result.current.partial !== undefined",
      ].join("\n"),
    )
    expect(notes).toEqual([
      { line: 2, message: expect.stringContaining("a success's `result` is its `value`") as unknown },
    ])
  })

  test("keeps FormOutcome where it can't rewrite it, with the note", () => {
    const source = [
      'import { FormOutcome } from "@eskais/app-sdk"',
      "expect(sent).toMatchObject({ outcome: FormOutcome.done })",
    ].join("\n")
    const { source: migrated, notes } = migrateFormResults(source)
    expect(migrated).toBe(source)
    expect(notes).toHaveLength(1)
  })

  test("renames ActionFormSubmit to ActionFormResult", () => {
    const source = 'import type { ActionFormSubmit } from "@eskais/app-sdk/react"\nlet sent: ActionFormSubmit<Order>'
    expect(migrateNames(source, true).source).toBe(
      'import type { ActionFormResult } from "@eskais/app-sdk/react"\nlet sent: ActionFormResult<Order>',
    )
  })
})
