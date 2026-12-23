import { describe, expect, test } from "vitest"

import { createDialogQueue } from "../../src/dialogs/dialogs.ts"
import { DialogKind } from "../../src/index.ts"

describe("createDialogQueue", () => {
  test("without a host, a dialog fails with what to render", async () => {
    await expect(createDialogQueue().confirm({ title: "Delete?" })).rejects.toThrow("<NavDialogs />")
  })

  test("one dialog at a time, the rest in order, each with its answer", async () => {
    const queue = createDialogQueue()
    const host = {}
    const detach = queue.attach(host)
    const first = queue.confirm({ title: "Approve?" })
    const second = queue.prompt({ title: "Reason" })
    const third = queue.alert({ title: "Done" })
    expect(queue.getSnapshot()).toMatchObject({ host, waiting: 2, current: { kind: DialogKind.confirm } })
    const firstId = queue.getSnapshot().current!.id
    queue.settle(firstId, true)
    queue.settle(firstId, false)
    expect(await first).toBe(true)
    expect(queue.getSnapshot().current).toMatchObject({ kind: DialogKind.prompt, request: { title: "Reason" } })
    queue.settle(queue.getSnapshot().current!.id, "Late delivery")
    expect(await second).toBe("Late delivery")
    queue.settle(queue.getSnapshot().current!.id, undefined)
    expect(await third).toBeUndefined()
    expect(queue.getSnapshot()).toMatchObject({ current: undefined, waiting: 0 })
    detach()
    expect(queue.getSnapshot().host).toBeUndefined()
  })

  test("the first host draws, a second waits as a spare, and clear dismisses every dialog", async () => {
    const queue = createDialogQueue()
    const first = {}
    const spare = {}
    const detachFirst = queue.attach(first)
    queue.attach(spare)
    expect(queue.getSnapshot().host).toBe(first)
    detachFirst()
    expect(queue.getSnapshot().host).toBe(spare)
    const confirm = queue.confirm({ title: "Leave?" })
    const prompt = queue.prompt({ title: "Name" })
    queue.clear()
    expect([await confirm, await prompt]).toEqual([false, null])
  })
})
