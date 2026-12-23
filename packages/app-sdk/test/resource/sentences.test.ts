import { describe, expect, test } from "vitest"
import { z } from "zod"

import {
  conflictText,
  data,
  dataLabelsOf,
  defineErrors,
  defineLocale,
  defineResource,
  EditConflict,
  ErrorReason,
  FormStage,
  Hidden,
  memoryService,
  numberField,
  ResourceAction,
  serviceError,
  ServiceErrorKind,
  textField,
  type ResourceCan,
  type ResourceSentences,
} from "../../src/index.ts"

const chair = z.object({ id: z.number(), name: z.string(), price: z.number() })
type Chair = z.infer<typeof chair>
const base: Chair = { id: 1, name: "Oak", price: 10 }
const current: Chair = { ...base, price: 12 }

function chairs(options: { messages?: ResourceSentences<Chair>; can?: ResourceCan<Chair> } = {}) {
  return defineResource<Chair>()("chairs", {
    one: "Chair",
    other: "Chairs",
    service: memoryService(chair, { rows: [base] }),
    title: (row) => row.name,
    fields: {
      id: data(z.number()),
      name: textField(),
      price: numberField({ required: true }),
    },
    ...options,
  })
}

const conflict = (serverMessage?: string) =>
  new EditConflict<Chair>(
    serviceError(ServiceErrorKind.conflict, "409", serverMessage === undefined ? {} : { serverMessage }),
    { base, current, mine: {} },
  )

describe("a resource's sentences", () => {
  test("come before the catalog's, each with the record", () => {
    const own = chairs({
      messages: { created: (row) => `${row.name} added`, saved: (row) => `${row.name} kept`, removed: () => "Gone" },
    })
    expect(own.successText(FormStage.create, base)).toBe("Oak added")
    expect(own.successText(FormStage.edit, base)).toBe("Oak kept")
    expect(own.removedText(base)).toBe("Gone")
    expect(chairs().removedText(base)).toBeUndefined()
  })

  test("the heading is the title unless the resource gives one", () => {
    expect(chairs().heading(base)).toBe("Oak")
  })

  test("a conflict says the resource's sentence, else the backend's, else the catalog's", () => {
    const locale = defineLocale("en")
    const words = { errors: defineErrors(), locale, labels: dataLabelsOf(locale) }
    const own = chairs({ messages: { conflict: (row, now) => `${row.price} is now ${now?.price ?? 0}` } })
    expect(conflictText(own, conflict("Ana changed it."), words)).toBe("10 is now 12")
    expect(conflictText(chairs(), conflict("Ana changed it."), words)).toBe("Ana changed it.")
    expect(conflictText(chairs(), conflict(), words)).toBe(words.labels.errors[ErrorReason.editConflict])
    expect(conflictText(chairs(), conflict(), words, "Changed")).toBe("Changed")
  })
})

describe("visibleFor", () => {
  test("is false for a verb `can` hides, and true for one it only refuses", () => {
    const resource = chairs({ can: { remove: Hidden, update: false } })
    expect(resource.visibleFor(ResourceAction.remove, base)).toBe(false)
    expect(resource.visibleFor(ResourceAction.update, base)).toBe(true)
    expect(resource.visibleFor(ResourceAction.create)).toBe(true)
  })

  test("is false for what the service or the resource doesn't have: a restore, a history", () => {
    expect(chairs().visibleFor(ResourceAction.restore, base)).toBe(false)
    expect(chairs().visibleFor(ResourceAction.history, base)).toBe(false)
  })
})
