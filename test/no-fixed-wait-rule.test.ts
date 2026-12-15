import { readFileSync } from "node:fs"
import { expect, test } from "vitest"

import { eskaisLinter } from "./helpers/eskais-lint"

const { lint } = eskaisLinter("eskais-fixed-wait-rule-")
const flagged = (source: string) => {
  const diagnostics = lint({ "eskais/no-fixed-wait": "error" }, source, "flow.spec.ts")
  return () => diagnostics().map(({ line, message }) => [line, message.split(/[ :]/u)[0]])
}

const flagsWaitForTimeout = flagged(`export async function steps(page, phone, frame) {
  await page.waitForTimeout(1600)
  await phone.waitForTimeout(100)
  await frame?.waitForTimeout(50)
}`)
test("flags waitForTimeout on a page of any name, and on a frame", () => {
  expect(flagsWaitForTimeout()).toEqual([
    [2, "waitForTimeout"],
    [3, "waitForTimeout"],
    [4, "waitForTimeout"],
  ])
})

const flagsNetworkIdle = flagged(`export async function steps(page) {
  await page.goto("/", { waitUntil: "networkidle" })
  await page.waitForLoadState("networkidle")
  await page.goto("/", { waitUntil: "networkidle0" })
}`)
test("flags networkidle wherever it is asked for", () => {
  expect(flagsNetworkIdle()).toEqual([
    [2, '"networkidle"'],
    [3, '"networkidle"'],
    [4, '"networkidle0"'],
  ])
})

const flagsSleeps = flagged(`import { setTimeout as sleep } from "node:timers/promises"
export async function steps(page) {
  await new Promise((resolve) => setTimeout(resolve, 300))
  await new Promise((done) => {
    setTimeout(done, 300)
  })
  await new Promise((done) => window.setTimeout(() => done(), delay))
  await page.evaluate(() => new Promise((done) => setTimeout(done, 100)))
  await sleep(300)
}`)
test("flags a promise that only resolves after a timeout, in the test or in the page", () => {
  expect(flagsSleeps().map(([line]) => line)).toEqual([3, 4, 7, 8, 9])
})

const leavesConditions = flagged(`export async function steps(page) {
  await page.getByRole("dialog").waitFor()
  await page.waitForFunction(() => document.querySelector("[data-ending-style]") === null)
  await page.waitForLoadState("load")
  await new Promise((done) => requestAnimationFrame(() => setTimeout(done, 0)))
  await new Promise((resolve) => setTimeout(resolve))
  await new Promise((resolve) => setTimeout(resolve, 0))
  await new Promise((resolve) => server.listen(0, resolve))
  setTimeout(() => controller.abort(), 5000)
  const label = "networkidle is discouraged"
}`)
test("leaves waits for a condition, a frame, a turn of the event loop and a plain timer", () => {
  expect(leavesConditions()).toEqual([])
})

const acceptsDisableComment = flagged(`export async function steps(page) {
  // oxlint-disable-next-line eskais/no-fixed-wait -- nothing may open for half the tooltip's delay
  await page.waitForTimeout(300)
}`)
test("accepts a disable comment with the reason", () => {
  expect(acceptsDisableComment()).toEqual([])
})

type Override = { files: string[]; rules: Record<string, unknown> }
const config = (path: string) => JSON.parse(readFileSync(path, "utf8")) as { overrides: Override[] }
const overridesWith = (path: string) => config(path).overrides.filter(({ rules }) => "eskais/no-fixed-wait" in rules)

test("the repo's config runs it on the browser checks, and the shipped preset on a consumer's browser tests", () => {
  const [on] = overridesWith(".oxlintrc.json")
  expect(on).toEqual({ files: ["tooling/**"], rules: { "eskais/no-fixed-wait": "error" } })
  const [shipped] = overridesWith("registry/rules/eskais-ui.oxlintrc.json")
  expect(shipped?.rules["eskais/no-fixed-wait"]).toBe("warn")
  expect(shipped?.files).toContain("**/*.spec.{ts,tsx,js,mjs}")
})
