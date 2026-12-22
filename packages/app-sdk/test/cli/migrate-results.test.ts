import { describe, expect, test } from "vitest"

import { migrateResults } from "../../src/cli/migrate-results.ts"

const imports = 'import { defineAction as action, useAction } from "@eskais/app-sdk"\n'

describe("migrateResults", () => {
  test("reads value once ok where a run is used as a value, and lists a run passed on", () => {
    const code = [
      "const save = useAction(saveOrder)",
      "const { run: send } = useAction(sendOrder)",
      "const saved = await save.run(input)",
      "void send().then((order) => open(order))",
      "await save.run(input)",
      "<button onClick={save.run} />",
    ].join("\n")
    const { source, notes } = migrateResults(imports + code)
    const ok = ".then((result) => (result.ok ? result.value : undefined))"
    expect(source.slice(imports.length).split("\n").slice(2, 5)).toEqual([
      `const saved = await save.run(input)${ok}`,
      `void send()${ok}.then((order) => open(order))`,
      "await save.run(input)",
    ])
    expect(notes.map((found) => found.line)).toEqual([7])
    expect(migrateResults(source).source).toBe(source)
  })

  test("renames a dialog's submit to run, and reads a dialog's, a bulk run's and an actor's value once ok", () => {
    const head = 'import { defineApp, useActionDialog, useBulkAction } from "@eskais/app-sdk"\n'
    const code = [
      "const dialog = useActionDialog(refund, target)",
      "const { submit } = useActionDialog(cancel, target)",
      "const { submit: send } = useActionDialog(ship, target)",
      "const bulk = useBulkAction(pay)",
      "const me = app.as(user)",
      "const refunded = await dialog.submit(input)",
      "void submit(input).then(done)",
      "await send(input)",
      "const paid = await bulk.run(target)",
      "const shipped = await app.as(user).run(ship, { on: row })",
      "const archived = await me.run(archive, { on: row })",
      "try {",
      "  await me.run(archive, { on: row })",
      "} catch (error) {}",
    ].join("\n")
    const { source, notes } = migrateResults(head + code)
    const ok = ".then((result) => (result.ok ? result.value : undefined))"
    expect(source.slice(head.length).split("\n").slice(0, 13)).toEqual([
      "const dialog = useActionDialog(refund, target)",
      "const { run: submit } = useActionDialog(cancel, target)",
      "const { run: send } = useActionDialog(ship, target)",
      "const bulk = useBulkAction(pay)",
      "const me = app.as(user)",
      `const refunded = await dialog.run(input)${ok}`,
      `void submit(input)${ok}.then(done)`,
      "await send(input)",
      `const paid = await bulk.run(target)${ok}`,
      `const shipped = await app.as(user).run(ship, { on: row })${ok}`,
      `const archived = await me.run(archive, { on: row })${ok}`,
      "try {",
      "  await me.run(archive, { on: row })",
    ])
    expect(notes.map((found) => found.line)).toEqual([14])
    expect(migrateResults(source).source).toBe(source)
  })

  test("lists a hook's run inside a try or followed by .catch, which a failure no longer reaches", () => {
    const code = [
      "const save = useAction(saveOrder)",
      "try {",
      "  await save.run(input)",
      "} catch (error) {",
      "  report(error)",
      "}",
      "void save.run(input).catch(report)",
      "void save.run(input)",
    ].join("\n")
    const { notes } = migrateResults(imports + code)
    expect(notes.map((found) => [found.line, found.message.includes("never rejects")])).toEqual([
      [4, true],
      [8, true],
    ])
  })
  test("reads runAction, runActionNow and useWorkflow's run through .value, and lists them inside a try", () => {
    const blockImports = 'import { runAction as run, runActionNow, useWorkflow } from "@eskais/app-sdk/react"\n'
    const code = [
      "const moved = await run(client, move, target, input, layer)",
      "const status = useWorkflow(flow, row)",
      'const sent = await status.run("send")',
      "try {",
      "  await runActionNow(client, archive, target, layer, notify)",
      "} catch {}",
    ].join("\n")
    const { source, notes } = migrateResults(blockImports + code)
    const ok = ".then((result) => (result.ok ? result.value : undefined))"
    expect(source.slice(blockImports.length).split("\n").slice(0, 3)).toEqual([
      `const moved = await run(client, move, target, input, layer)${ok}`,
      "const status = useWorkflow(flow, row)",
      `const sent = await status.run("send")${ok}`,
    ])
    expect(notes.map((found) => [found.line, found.message.includes("throwIfFailed")])).toEqual([[6, true]])
  })
  test("leaves a run already read as a 0.13 result, so a reinstalled block or new code stays as it is", () => {
    const blockImports =
      'import { defineApp, runAction, runActionNow, throwIfFailed, useAction } from "@eskais/app-sdk/react"\n'
    const code = [
      "const sent = runActionNow(client, command, target, layer, notify).then(throwIfFailed)",
      "const kept = throwIfFailed(await runAction(client, move, target, input, layer))",
      "const result = await runAction(client, move, target, input, layer)",
      "if (result.ok) show(result.value)",
      "const press = useAction(archive, row)",
      "try {",
      "  const outcome = await press.run()",
      "  if (!outcome.ok) warn(outcome.reason)",
      "} catch {}",
      "const done = await app.as(user).run(archive)",
      "if (done.ok) show(done.value)",
    ].join("\n")
    const { source, notes } = migrateResults(blockImports + code)
    expect(source).toBe(blockImports + code)
    expect(notes).toEqual([])
  })
  test("leaves a file that imports a 0.13 result name, whose runs are results already", () => {
    const code = [
      'import { defineApp, type ActionResult } from "@eskais/app-sdk"',
      "export const ran = app.as(user).run(reindex)",
      "export function refundNow(order: Order): Promise<ActionResult<void>> {",
      "  return app.as(user).run(refund, { on: order })",
      "}",
    ].join("\n")
    expect(migrateResults(code)).toEqual({ source: code, notes: [] })
  })
})
