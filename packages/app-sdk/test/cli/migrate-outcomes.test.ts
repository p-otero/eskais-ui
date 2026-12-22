import { describe, expect, test } from "vitest"

import { migrateOutcomes } from "../../src/cli/migrate-outcomes.ts"

const imports = 'import { defineAction as action, defineErrors, FeedbackPlace } from "@eskais/app-sdk"\n'
const unplaced = 'import { defineAction as action, defineErrors } from "@eskais/app-sdk"\n'
const migrated = (code: string) => migrateOutcomes(imports + code)
const lines = (code: string) => migrated(code).notes.map((found) => found.line)

describe("migrateOutcomes", () => {
  test("moves feedback.success to success, and keeps words already there", () => {
    expect(migrated('action({ id: "a", feedback: { success: msg("done") }, run })').source).toBe(
      `${imports}action({ id: "a", success: msg("done"), run })`,
    )
    expect(migrated('action(orders, { id: "a", feedback: { success: FeedbackPlace.silent } })').source).toBe(
      `${unplaced}action(orders, { id: "a", success: false })`,
    )
    expect(migrated('action({ id: "a", feedback: { success: FeedbackPlace.toast }, run })').source).toBe(
      `${unplaced}action({ id: "a", run })`,
    )
    const current = 'action({ id: "a", success: msg("done"), error: { 409: "Taken." } })'
    expect(migrated(current)).toEqual({ source: imports + current, notes: [] })
  })

  test("turns a 0.12 place given as the success into its words: silent none, toast the default, others noted", () => {
    expect(migrated('action({ id: "a", success: FeedbackPlace.silent, run })').source).toBe(
      `${unplaced}action({ id: "a", success: false, run })`,
    )
    expect(migrated('action({ id: "a", success: FeedbackPlace.toast, run })').source).toBe(
      `${unplaced}action({ id: "a", run })`,
    )
    expect(lines('action({ id: "a", success: FeedbackPlace.inline, run })')).toEqual([2])
  })

  test("drops an action's feedback.error with a note on where a place goes now", () => {
    const { source, notes } = migrated('action({ id: "a", feedback: { success: "Done", error: FeedbackPlace.page } })')
    expect(source).toBe(`${unplaced}action({ id: "a", success: "Done" })`)
    expect(notes.map((found) => found.line)).toEqual([2])
    expect(notes[0]?.message).toContain("defineErrors")
  })

  test("renames failure to error, and keys errors' messages by their status or code", () => {
    expect(migrated('action({ id: "a", failure: (error) => error.message, run })').source).toBe(
      `${imports}action({ id: "a", error: (error) => error.message, run })`,
    )
    const { source, notes } = migrated(
      [
        "action({",
        '  id: "a",',
        "  errors: {",
        '    quota: { status: 409, message: msg("quota") },',
        '    frozen: { status: 409, code: "team_frozen", message: "Frozen." },',
        "  },",
        "  run,",
        "})",
      ].join("\n"),
    )
    expect(source).toBe(
      `${imports}action({\n  id: "a",\n  error: { 409: msg("quota"), team_frozen: "Frozen." },\n  run,\n})`,
    )
    expect(notes.map((found) => found.line)).toEqual([4])
  })

  test("leaves an error without words or its own place for a person to settle", () => {
    const code =
      'action({ id: "a", errors: { quota: { status: 409 }, busy: { code: "busy", message: "Busy.", feedback: FeedbackPlace.page } }, run })'
    const { source, notes } = migrated(code)
    expect(source).toBe(imports + code)
    expect(notes).toHaveLength(2)
  })

  test("renames onDone to onSuccess in options and props, and lists a shorthand it leaves", () => {
    const { source, notes } = migrated(
      [
        "const a = useAction(exportAll, { onDone: (done) => save(done.result) })",
        "const b = <ResourceImport importer={importer} onDone={announce} />",
        "const c = useRowActions(orders, row, actions, { onDone })",
      ].join("\n"),
    )
    expect(source).toBe(
      imports +
        [
          "const a = useAction(exportAll, { onSuccess: (done) => save(done.result) })",
          "const b = <ResourceImport importer={importer} onSuccess={announce} />",
          "const c = useRowActions(orders, row, actions, { onDone })",
        ].join("\n"),
    )
    expect(notes.map((found) => found.line)).toEqual([4])
  })

  test("renames feedback to place in defineErrors' reasons and codes, and lists mutations", () => {
    const { source, notes } = migrated(
      [
        "defineErrors({",
        "  reasons: { conflict: { feedback: FeedbackPlace.dialog } },",
        '  codes: { card_declined: { message: "Declined.", feedback: FeedbackPlace.page } },',
        "  mutations: { success: FeedbackPlace.toast },",
        "})",
      ].join("\n"),
    )
    expect(source).toBe(
      imports +
        [
          "defineErrors({",
          "  reasons: { conflict: { place: FeedbackPlace.dialog } },",
          '  codes: { card_declined: { message: "Declined.", place: FeedbackPlace.page } },',
          "  mutations: { success: FeedbackPlace.toast },",
          "})",
        ].join("\n"),
    )
    expect(notes.map((found) => found.line)).toEqual([5])
  })

  test("turns effects' external reach into confirm, drops any other reach and the Reach import", () => {
    const reach = 'import { defineAction as action, Reach } from "@eskais/app-sdk"\n'
    const bare = 'import { defineAction as action } from "@eskais/app-sdk"\n'
    const external = migrateOutcomes(
      `${reach}action(orders, { id: "refund", effects: { reach: Reach.external }, run })`,
    )
    expect(external.source).toBe(`${bare}action(orders, { id: "refund", confirm: true, run })`)
    expect(external.notes.map((found) => found.message)).toEqual([expect.stringContaining("agent: AgentPolicy.ask")])
    expect(migrateOutcomes(`${bare}action({ id: "mail", effects: { reach: "external" } })`).source).toBe(
      `${bare}action({ id: "mail", confirm: true })`,
    )
    expect(migrateOutcomes(`${reach}action({ id: "save", effects: { reach: Reach.server }, run })`)).toEqual({
      source: `${bare}action({ id: "save", run })`,
      notes: [],
    })
    expect(
      migrateOutcomes(`${reach}action({ id: "pay", confirm: { title: "Pay?" }, effects: { reach: Reach.external } })`)
        .source,
    ).toBe(`${bare}action({ id: "pay", confirm: { title: "Pay?" } })`)
  })

  test("lists effects it can't read and keeps them", () => {
    const code = `${unplaced}action({ id: "a", effects: shared, run })`
    const { source, notes } = migrateOutcomes(code)
    expect(source).toBe(code)
    expect(notes[0]?.message).toContain("AgentPolicy.never")
  })
})
