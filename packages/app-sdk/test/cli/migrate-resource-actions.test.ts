import { describe, expect, test } from "vitest"

import { migrateResourceActions } from "../../src/cli/migrate-resource-actions.ts"

describe("migrateResourceActions", () => {
  test("drops the annotation 0.12 needed on a resource's actions, so actions() keeps their types", () => {
    const source = [
      'import { defineResource } from "@eskais/app-sdk"',
      'const orders = defineResource<Order>()({ key: "orders", actions: (): readonly unknown[] => [markPaid] })',
      'const users = defineResource<User>()({ key: "users", actions: (): unknown[] => [block] })',
    ].join("\n")
    expect(migrateResourceActions(source).source).toBe(
      [
        'import { defineResource } from "@eskais/app-sdk"',
        'const orders = defineResource<Order>()({ key: "orders", actions: () => [markPaid] })',
        'const users = defineResource<User>()({ key: "users", actions: () => [block] })',
      ].join("\n"),
    )
  })

  test("leaves a file that defines no resource alone", () => {
    const source = "const menu = { actions: (): readonly unknown[] => [] }"
    expect(migrateResourceActions(source).source).toBe(source)
  })
})
