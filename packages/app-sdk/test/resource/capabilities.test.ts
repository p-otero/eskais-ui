import { describe, expect, test } from "vitest"
import { z } from "zod"

import {
  data,
  defineResource,
  memoryService,
  numberField,
  readOnlyService,
  ResourceAction,
  ServiceErrorKind,
  textField,
  type EditableResource,
  type ListableResource,
} from "../../src/index.ts"
import { writesOf } from "../../src/index.ts"
import { denied } from "../decisions.ts"
import { failure } from "../fixtures.ts"

const subscriptionSchema = z.object({ id: z.string(), plan: z.string(), seats: z.number() })
type Subscription = z.infer<typeof subscriptionSchema>

const current: Subscription = { id: "me", plan: "team", seats: 5 }
const signal = () => new AbortController().signal

const listable = <T, Id, F>(resource: ListableResource<T, Id, F>) => resource.key
const editable = <T, Id, F>(resource: EditableResource<T, Id, F>) => resource.key

describe("resources typed by what their service can do", () => {
  test("a service that only gets is a record: no block that lists or writes takes it, and it refuses both", async () => {
    const subscription = defineResource("subscription", {
      one: "Subscription",
      other: "Subscriptions",
      service: readOnlyService<Subscription>({ get: () => Promise.resolve(current) }),
      title: (row) => row.plan,
      fields: {
        id: data(z.string()),
        plan: textField(),
        seats: numberField(),
      },
    })
    // @ts-expect-error -- Spec: a service with no list makes a resource no list block takes
    listable(subscription)
    // @ts-expect-error -- Spec: a read-only service makes a resource no form takes
    editable(subscription)
    expect(await subscription.service.get("me", { signal: signal() })).toEqual(current)
    expect(
      (
        await failure(
          subscription.service.list({ filter: {}, sort: [], size: 20, position: { page: 1 } }, { signal: signal() }),
        )
      ).kind,
    ).toBe(ServiceErrorKind.forbidden)
    expect(subscription.check(ResourceAction.create)).toEqual(denied("this resource is read-only"))
    expect(subscription.service.create).toBeUndefined()
  })

  test("a service with every write keeps them callable on the resource, and any other checks first", async () => {
    const plans = defineResource("plans", {
      one: "Plan",
      other: "Plans",
      service: memoryService<Subscription, string>(subscriptionSchema, { rows: [current] }),
      title: (row) => row.plan,
      fields: {
        id: data(z.string()),
        plan: textField(),
        seats: numberField({ required: true }),
      },
    })
    expect(listable(plans)).toBe("plans")
    expect(editable(plans)).toBe("plans")
    const row = await plans.service.update("me", { seats: 6 }, { signal: signal() })
    expect(row.seats).toBe(6)
    const reader = readOnlyService<Subscription>({
      list: () => Promise.resolve({ items: [current] }),
      get: () => Promise.resolve(current),
    })
    expect((await failure(writesOf(reader).create({}, { signal: signal() }))).kind).toBe(ServiceErrorKind.forbidden)
  })
})
