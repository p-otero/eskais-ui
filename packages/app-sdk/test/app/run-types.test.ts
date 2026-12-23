import { z } from "zod"

import { checkAction } from "../../src/entry/blocks.ts"
import { MutationObserver, QueryClient } from "@tanstack/query-core"
import { expect, expectTypeOf, test } from "vitest"

import {
  ActionFailure,
  data,
  DecisionKind,
  decisionOf,
  defineAction,
  defineApp,
  defineResource,
  memoryService,
  numberField,
  TargetKind,
} from "../../src/index.ts"
import { isRecord } from "../../src/core/guards.ts"
import { ActionMutationError, mutationOptionsOf } from "../../src/query/index.ts"
import type { ActionResult } from "../../src/action/action-result.ts"

const order = z.object({ id: z.number(), total: z.number() })
type Order = z.infer<typeof order>
type Customer = { id: number; name: string }

const orders = defineResource("orders", {
  one: "Order",
  other: "Orders",
  service: memoryService(order, { rows: [{ id: 1, total: 5 }] }),
  title: (row) => String(row.id),
  fields: {
    id: data(z.number()),
    total: numberField({ required: true }),
  },
})
const discount = defineAction<Order, { percent: number }>(orders, {
  id: "orders.discount",
  run: () => Promise.resolve(),
})
const close = defineAction(orders, { id: "orders.close", run: () => Promise.resolve() })
const archive = defineAction<Order, undefined, Order>(orders, {
  id: "orders.archive",
  run: () => Promise.resolve({ id: 1, total: 5 }),
})
const app = defineApp({ resources: [orders], actions: [discount, close, archive] })

test("run takes the action's own rows and input, the input required when the action has one", () => {
  const me = app.as(null)
  const customer: Customer = { id: 1, name: "Ana" }
  const typed = () => [
    me.run(discount, { on: 1, input: { percent: 5 } }),
    // @ts-expect-error the input is required
    me.run(discount, { on: 1 }),
    // @ts-expect-error the action's input, not another
    me.run(discount, { on: 1, input: { percent: "5" } }),
    // @ts-expect-error a customer isn't an order
    me.run(close, { on: customer }),
    me.run(close, { on: [1, 2] }),
    me.run(close),
    me.run(archive, { on: 1 }),
    me.run(archive),
    me.check(close, { on: { id: 1, total: 5 } }),
    // @ts-expect-error check takes the action's rows too
    me.check(close, { on: customer }),
    me.run(["update", orders], { on: 1, input: { total: 6 } }),
    // @ts-expect-error a resource's verbs take its own rows
    me.run(["update", orders], { on: customer }),
    me.check(discount, { on: { id: 1, total: 5 } }),
    // @ts-expect-error check takes no input: whether it's valid is the schema's and the server's to say
    me.check(discount, { on: { id: 1, total: 5 }, input: { percent: 5 } }),
    // @ts-expect-error check decides on rows it has, not ids
    me.check(close, { on: 1 }),
  ]
  expect(typed).toBeTypeOf("function")
  const runs = () => ({
    created: me.run(["create", orders], { input: { total: 6 } }),
    updated: me.run(["update", orders], { on: [1, 2], input: { total: 6 } }),
    archived: me.run(archive, { on: 1 }),
  })
  type Runs = ReturnType<typeof runs>
  expectTypeOf<Awaited<Runs["created"]>>().toExtend<ActionResult<Order>>()
  expectTypeOf<Awaited<Runs["updated"]>>().toExtend<ActionResult<Order[]>>()
  expectTypeOf<Awaited<Runs["archived"]>>().toEqualTypeOf<ActionResult<Order>>()
  const options = mutationOptionsOf(discount, { me })
  // @ts-expect-error a mutation's variables need the input too
  const missing: Parameters<typeof options.mutationFn>[0] = { on: 1 }
  expect(missing).toEqual({ on: 1 })
})

test("can gets the row typed, the person's permissions and the person", () => {
  const post = z.object({ id: z.number(), authorId: z.number() })
  type Post = z.infer<typeof post>
  const posts = defineResource<Post>()("posts", {
    one: "Post",
    other: "Posts",
    service: memoryService(post, { rows: [] }),
    title: (row) => String(row.id),
    fields: {
      id: data(z.number()),
      authorId: numberField({ required: true }),
    },
    can: {
      get: ({ row, has }) => {
        expectTypeOf(row).toEqualTypeOf<Post | undefined>()
        return has("posts.read")
      },
    },
  })
  const publish = defineAction(posts, {
    id: "posts.publish",
    can: ({ row, user }) => {
      expectTypeOf(row).exclude<undefined>().toExtend<Post>()
      expectTypeOf(row).extract<undefined>().toEqualTypeOf<undefined>()
      return isRecord(user) && user.id === row?.authorId
    },
    run: () => Promise.resolve(),
  })
  expect(checkAction(publish, { kind: TargetKind.row, row: { id: 1, authorId: 2 } })).toMatchObject({
    kind: DecisionKind.denied,
  })
  expect(posts.key).toBe("posts")
})

test("memoryService's rows don't widen the schema's row", () => {
  const ticket = z.object({ id: z.number(), status: z.enum(["open", "closed"]) })
  const service = memoryService(ticket, { rows: [{ id: 1, status: "open" }] })
  expectTypeOf<Awaited<ReturnType<typeof service.get>>>().toEqualTypeOf<z.infer<typeof ticket>>()
  // @ts-expect-error a row the schema doesn't allow
  memoryService(ticket, { rows: [{ id: 1, status: "lost" }] })
})

test("a mutation refused by the app fails with the person's sentence, and the decision behind it", async () => {
  const restricted = defineAction(orders, {
    id: "orders.refund",
    can: ({ has }) => has("orders.refund"),
    run: () => Promise.resolve(),
  })
  const shop = defineApp({ resources: [orders], actions: [restricted] })
  const errors: ActionMutationError[] = []
  const mutation = new MutationObserver(new QueryClient(), {
    ...mutationOptionsOf(restricted, { me: shop.as(null) }),
    onError: (error) => {
      expectTypeOf(error).toEqualTypeOf<ActionMutationError>()
      errors.push(error)
    },
  })
  await mutation.mutate({ on: 1 }).catch(() => undefined)
  expect(errors.map((error) => error.message)).toEqual(["You don't have permission"])
  expect(errors[0]?.reason).toBe(ActionFailure.denied)
  expect(decisionOf(errors[0])).toMatchObject({ kind: DecisionKind.denied, rule: "orders.refund:can" })
})
