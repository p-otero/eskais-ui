import { describe, expect, test } from "vitest"

import { migrateHooks } from "../../src/cli/migrate-hooks.ts"

const imports = 'import { useActionForm as useForm } from "@eskais/app-sdk/react"\n'
const migrated = (call: string) => migrateHooks(imports + call).source.slice(imports.length)

describe("migrateHooks", () => {
  test("puts useActionForm's target in its options as `on`", () => {
    expect(migrated("useForm(invite, target)")).toBe("useForm(invite, { on: target })")
    expect(migrated("useForm(invite, undefined, { label })")).toBe("useForm(invite, { label })")
    expect(migrated("useForm(invite, target, options)")).toBe("useForm(invite, { on: target, ...options })")
    expect(migrated("useForm<Row>(invite, row, { partial, })")).toBe("useForm<Row>(invite, { on: row, partial })")
  })

  test("leaves a call already on 0.13 and a file that doesn't import it", () => {
    expect(migrated("useForm(invite, { on: row, label })")).toBe("useForm(invite, { on: row, label })")
    expect(migrated("useForm(invite)")).toBe("useForm(invite)")
    const own = "useActionForm(invite, target)"
    expect(migrateHooks(own).source).toBe(own)
  })

  test("leaves options without a target as written: an object literal with no `kind` is no ActionTarget", () => {
    const source = [
      'import { useAction } from "@eskais/app-sdk/react"',
      'const a = useAction(exportAll, { onDone: (blob) => save(blob, "orders.csv") })',
      "const b = useAction(refund, { onError, on: order })",
      "const c = useAction(refund, {})",
    ].join("\n")
    expect(migrateHooks(source)).toEqual({ source, notes: [] })
  })

  test("leaves a read of useDataLayer().app alone: 0.12 had none, and 0.13's nav-sign-in reads it", () => {
    const source = [
      'import { useDataLayer as useLayer } from "@eskais/app-sdk/react"',
      "const { app, session } = useLayer()",
      "const layer = useLayer()",
      "const other = layer.app",
    ].join("\n")
    expect(migrateHooks(source)).toEqual({ source, notes: [] })
  })

  test("gives every hook, runAction and the blocks the row itself as `on`, and drops ActionTargetKind once unused", () => {
    const source = [
      'import { ActionTargetKind, type Order } from "@eskais/app-sdk"',
      'import { runAction, runActionNow, useAction, useActionDialog } from "@eskais/app-sdk/react"',
      "const a = useAction(refund, { kind: ActionTargetKind.row, row: order })",
      'const b = useActionDialog(rename, { kind: "row", row }, { closeOnSuccess: false })',
      "const d = runAction(client, refund, { kind: ActionTargetKind.none }, undefined, layer)",
      "const e = runAction(client, refund, { kind: ActionTargetKind.row, row: order } as const, input, layer)",
      "const f = runActionNow(client, archive, { kind: ActionTargetKind.row, row }, layer, notify)",
      "const g = <ResourceActionButton action={refund} target={{ kind: ActionTargetKind.row, row: order }} />",
      "const h = <ActionForm action={invite} target={{ kind: ActionTargetKind.none }} />",
      "const i = bulk.run(view.selection.actionTarget(rows))",
    ].join("\n")
    const { source: out, notes } = migrateHooks(source)
    expect(out.split("\n")).toEqual([
      'import { type Order } from "@eskais/app-sdk"',
      'import { runAction, runActionNow, useAction, useActionDialog } from "@eskais/app-sdk/react"',
      "const a = useAction(refund, { on: order })",
      "const b = useActionDialog(rename, { on: row, closeOnSuccess: false })",
      "const d = runAction(client, refund, {}, layer)",
      "const e = runAction(client, refund, { on: order, input }, layer)",
      "const f = runActionNow(archive, { on: row, client, layer, notify })",
      "const g = <ResourceActionButton action={refund} on={order} />",
      "const h = <ActionForm action={invite} />",
      "const i = bulk.run(view.selection.on(rows))",
    ])
    expect(notes).toEqual([])
    expect(migrateHooks(out)).toEqual({ source: out, notes: [] })
  })

  test("lists a target it can't read as a row, and leaves it on a second run", () => {
    const source = [
      'import { useAction } from "@eskais/app-sdk/react"',
      "const a = useAction(refund, target)",
      "const b = <ResourceActionButton action={refund} target={target} />",
    ].join("\n")
    const { source: out, notes } = migrateHooks(source)
    expect(out).toContain("useAction(refund, { on: target })")
    expect(out).toContain("<ResourceActionButton action={refund} on={target} />")
    expect(notes.map((note) => note.line)).toEqual([2, 3])
    expect(notes[0]?.message).toContain("`on` takes its row")
    expect(migrateHooks(out)).toEqual({ source: out, notes: [] })
  })
})
