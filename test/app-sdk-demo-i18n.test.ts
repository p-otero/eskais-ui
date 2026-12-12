import { expect, test } from "vitest"

import { main } from "../packages/app-sdk/src/cli/cli.ts"
import type { Problem } from "../packages/app-sdk/src/cli/i18n-check.ts"

test("the site's App SDK demo passes `app-sdk i18n check`, words no field the package ships, and keeps one key per word", () => {
  const lines: string[] = []
  const args = ["i18n", "check", "--messages", "apps/site/src/demo/messages", "--src", "apps/site/src/demo", "--json"]
  const code = main(args, process.cwd(), (line) => lines.push(line))
  const report = JSON.parse(lines.join("\n")) as { errors: number; problems: Problem[] }
  expect(code).toBe(0)
  expect(report.problems.map((problem) => [problem.code, problem.key ?? problem.keys])).toEqual([
    ["standard-duplicate", "demo.address"],
    ["repeated", ["resources.customers.one", "resources.orders.fields.customerId"]],
    ["repeated", ["resources.products.one", "resources.products.fields.name"]],
  ])
})
