import { QueryClient } from "@tanstack/query-core"
import { describe, expect, test, vi } from "vitest"
import { z } from "zod"

import { runGoverned } from "../../src/action/governed.ts"
import { checkAction } from "../../src/entry/blocks.ts"
import { DecisionKind, ResourceAction, TargetKind } from "../../src/core/constants.ts"
import { defineErrors } from "../../src/errors/define-errors.ts"
import { appLocale } from "../../src/i18n/app-locale.ts"
import { dataLabelsOf } from "../../src/i18n/labels.ts"
import {
  ActionFailure,
  createSession,
  data,
  defineAction,
  defineApp,
  defineBulkAction,
  defineResource,
  memoryService,
  serviceError,
  ServiceErrorKind,
  ServiceFailure,
  sessionScope,
  textField,
  type CanContext,
} from "../../src/index.ts"
import { resourceDetailKey } from "../../src/react/keys.ts"
import { resourceMutations } from "../../src/react/resource-mutations.ts"

const order = z.object({ id: z.number(), state: z.string(), can: z.object({ edit: z.boolean() }) })
type Order = z.infer<typeof order>
const locked: Order = { id: 1, state: "locked", can: { edit: false } }
const open: Order = { id: 2, state: "open", can: { edit: true } }
const editor = { id: 7, permissions: ["orders.edit"] }
const reader = { id: 8, permissions: [] }

const canEdit = ({ row, has }: CanContext & { row: Order | undefined }) => has("orders.edit") && row?.can.edit !== false

function ordersApp() {
  const service = memoryService(order, { rows: [locked, open] })
  const get = vi.spyOn(service, "get")
  const update = vi.spyOn(service, "update")
  const remove = vi.spyOn(service, "remove")
  const orders = defineResource("can-blocks-orders", {
    one: "Order",
    other: "Orders",
    service,
    title: (row) => row.state,
    fields: {
      id: data(z.number()),
      state: textField(),
      can: data(z.object({ edit: z.boolean() })),
    },
    can: { create: canEdit, update: canEdit, remove: canEdit },
  })
  const close = vi.fn((row: Order) => Promise.resolve(row.id))
  const closeOrder = defineAction(orders, {
    id: "orders.close",
    can: ({ row, has }) => has("orders.edit") && row?.can.edit === true,
    run: close,
  })
  const each = vi.fn((row: Order) => Promise.resolve(row.id))
  const closeMany = defineBulkAction(orders, {
    id: "orders.closeMany",
    can: ({ row, has }) => has("orders.edit") && (row === undefined || row.can.edit),
    each,
  })
  const app = defineApp({ resources: [orders], actions: [closeOrder, closeMany] })
  return { app, orders, closeOrder, close, closeMany, each, get, update, remove }
}

function writesFor(user: typeof editor, cached: boolean) {
  const made = ordersApp()
  const client = new QueryClient()
  const session = createSession({ user, permissions: user.permissions })
  if (cached)
    for (const row of [locked, open])
      client.setQueryData(resourceDetailKey(made.orders, made.orders.idKey(row.id), sessionScope(session)), row)
  const labels = dataLabelsOf(appLocale.get())
  const writes = resourceMutations(made.orders, { client, session, errors: defineErrors(), audit: undefined, labels })
  return { ...made, client, writes }
}

describe("`can` blocks: what it refuses is never sent", () => {
  test("an action on a row the screen holds", async () => {
    const { app, closeOrder, close } = ordersApp()
    expect(await app.as(editor).run(closeOrder, { on: locked })).toMatchObject({
      ok: false,
      reason: ActionFailure.denied,
    })
    expect(await app.as(editor).run(closeOrder, { on: open })).toEqual({ ok: true, value: open.id })
    expect(close).toHaveBeenCalledTimes(1)
  })

  test("an action by id reads the row and applies `can` to it", async () => {
    const { app, closeOrder, close, get } = ordersApp()
    expect(await app.as(editor).run(closeOrder, { on: locked.id })).toMatchObject({ ok: false })
    expect(await app.as(editor).run(closeOrder, { on: open.id })).toMatchObject({ ok: true })
    expect(get).toHaveBeenCalledTimes(2)
    expect(close).toHaveBeenCalledTimes(1)
  })

  test("app.as().run of an update, with the row and by id", async () => {
    const { app, orders, update } = ordersApp()
    const me = app.as(editor)
    const refused = await Promise.all(
      [locked, locked.id].map((on) => me.run([ResourceAction.update, orders], { on, input: { state: "closed" } })),
    )
    expect(refused).toMatchObject([
      { ok: false, reason: ActionFailure.denied },
      { ok: false, reason: ActionFailure.denied },
    ])
    expect(update).not.toHaveBeenCalled()
    expect(await me.run([ResourceAction.update, orders], { on: open.id, input: { state: "closed" } })).toMatchObject({
      ok: true,
    })
    expect(update).toHaveBeenCalledTimes(1)
  })

  test.each([true, false])("update and remove, the row cached: %s", async (cached) => {
    const { writes, update, remove, get } = writesFor(editor, cached)
    await expect(writes.update(locked.id, { state: "closed" })).rejects.toThrow(/./u)
    await expect(writes.remove({ kind: TargetKind.ids, ids: [locked.id] })).rejects.toThrow(/./u)
    expect([update.mock.calls.length, remove.mock.calls.length]).toEqual([0, 0])
    await writes.update(open.id, { state: "closed" })
    await writes.remove({ kind: TargetKind.ids, ids: [open.id] })
    expect([update.mock.calls.length, remove.mock.calls.length]).toEqual([1, 1])
    expect(get.mock.calls.length > 0).toBe(!cached)
  })

  test.each([true, false])("update and remove without the permission, the row cached: %s", async (cached) => {
    const { writes, update, remove } = writesFor(reader, cached)
    await expect(writes.update(open.id, { state: "closed" })).rejects.toThrow(/./u)
    await expect(writes.remove({ kind: TargetKind.ids, ids: [open.id] })).rejects.toThrow(/./u)
    expect([update.mock.calls.length, remove.mock.calls.length]).toEqual([0, 0])
  })

  test("a bulk action with one row `can` refuses sends none", async () => {
    const { app, closeMany, each } = ordersApp()
    expect(await app.as(editor).run(closeMany, { on: [open, locked] })).toMatchObject({ ok: false })
    expect(each).not.toHaveBeenCalled()
    expect(await app.as(editor).run(closeMany, { on: [open] })).toMatchObject({ ok: true })
    expect(each).toHaveBeenCalledTimes(1)
  })

  test("a select-all by query asks `can` with no row, and runs only what it allows", async () => {
    const { app, closeOrder, closeMany, close } = ordersApp()
    const everyOrder = { kind: TargetKind.query, filter: {}, except: [] } as const
    const session = app.as(editor)
    await expect(runGoverned(closeOrder, everyOrder, undefined, { session })).rejects.toThrow(/./u)
    expect(close).not.toHaveBeenCalled()
    expect(checkAction(closeMany, everyOrder, { session }).kind).toBe(DecisionKind.allowed)
    expect(checkAction(closeMany, everyOrder, { session: app.as(reader) }).kind).toBe(DecisionKind.denied)
  })

  test.each([ServiceErrorKind.conflict, ServiceErrorKind.forbidden])(
    "a %s from the server refreshes the rows the screen holds",
    async (kind) => {
      const { writes, client, update } = writesFor(editor, true)
      update.mockRejectedValueOnce(new ServiceFailure(serviceError(kind, "The backend says no.")))
      const invalidate = vi.spyOn(client, "invalidateQueries")
      await expect(writes.update(open.id, { state: "closed" })).rejects.toThrow("The backend says no.")
      expect(invalidate).toHaveBeenCalled()
    },
  )
})
