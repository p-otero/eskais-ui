import { describe, expect, test } from "vitest"

import { migrateEntries } from "../../src/cli/migrate-entries.ts"

describe("migrateEntries", () => {
  test("imports a moved name from the entry that exports it now, and keeps the rest where they were", () => {
    const source = [
      'import { defineJob, defineResource, type JobStatus } from "@eskais/app-sdk"',
      'import { useJob, useResourceList } from "@eskais/app-sdk/react"',
      "",
      "const job = defineJob({ id: 'x' })",
    ].join("\n")
    const { source: migrated, notes } = migrateEntries(source)
    expect(migrated).toBe(
      [
        'import { defineResource } from "@eskais/app-sdk"',
        'import { useResourceList } from "@eskais/app-sdk/react"',
        'import { defineJob, type JobStatus } from "@eskais/app-sdk/live"',
        'import { useJob } from "@eskais/app-sdk/live/react"',
        "",
        "const job = defineJob({ id: 'x' })",
      ].join("\n"),
    )
    expect(notes).toEqual([])
  })

  test("keeps an alias and a type-only import", () => {
    const source = 'import type { UploadTransport as Transport } from "@eskais/app-sdk"\n\nlet t: Transport'
    expect(migrateEntries(source).source).toBe(
      'import { type UploadTransport as Transport } from "@eskais/app-sdk/files"\n\nlet t: Transport',
    )
  })

  test("lists a name no entry exports, and one that is for the blocks only", () => {
    const source = 'import { createResourceList, isRecord } from "@eskais/app-sdk"\n'
    const { source: migrated, notes } = migrateEntries(source)
    expect(migrated).toContain('import { isRecord } from "@eskais/app-sdk/blocks"')
    expect(migrated).toContain('import { createResourceList } from "@eskais/app-sdk"')
    expect(notes.map((note) => note.message)).toEqual([
      expect.stringContaining("createResourceList isn't exported in 0.13") as unknown,
      expect.stringContaining("isRecord is plumbing for Eskais UI's blocks") as unknown,
    ])
  })

  test("leaves a file without App SDK imports alone", () => {
    const source = 'import { useState } from "react"\n'
    expect(migrateEntries(source)).toEqual({ source, notes: [] })
  })
})
