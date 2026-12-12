import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, describe, expect, test } from "vitest"

import { DESTRUCTIVE_WORDS as RULE_WORDS } from "../../../registry/rules/eskais-agent-rules.js"
import { agentEntrySource, DESTRUCTIVE_WORDS, findBrowser, findingMessage } from "../src/agent-check"

const dir = mkdtempSync(join(tmpdir(), "eskais-mockup-browser-find-"))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe("findBrowser", () => {
  test("takes ESKAIS_MOCKUP_BROWSER, then CHROME_PATH, when the file exists", () => {
    const browser = join(dir, "my-chrome")
    writeFileSync(browser, "")
    expect(findBrowser({ ESKAIS_MOCKUP_BROWSER: browser, CHROME_PATH: "nowhere" }, "linux")).toBe(browser)
    expect(findBrowser({ ESKAIS_MOCKUP_BROWSER: join(dir, "missing"), CHROME_PATH: browser }, "linux")).toBe(browser)
  })

  test("looks for a browser on the PATH, and returns null without one", () => {
    const onPath = join(dir, "chromium")
    writeFileSync(onPath, "")
    expect(findBrowser({ PATH: dir }, "linux")).toBe(onPath)
    expect(findBrowser({ PATH: join(dir, "empty") }, "linux")).toBeNull()
  })
})

test("the agent page creates the bridge before the screen mounts", () => {
  const source = agentEntrySource(true, "empty")
  expect(source).toContain('import { createAgent } from "@ui-sdk/react/agent"')
  expect(source.indexOf("createAgent()")).toBeLessThan(source.indexOf("createRoot(root).render"))
  expect(source).toContain('<Wrapper><Screen {...states["empty"]} /></Wrapper>')
})

test("says what to do about each finding", () => {
  expect(findingMessage({ kind: "unbound", control: "<button>" })).toContain("Use the registry component")
  expect(findingMessage({ kind: "unnamed", control: "The input c1" })).toContain("has no accessible name")
  expect(findingMessage({ kind: "unconfirmed", control: '<button> "Delete"' })).toContain("data-agent-confirm")
})

test("reads destructive labels with the same words as eskais/destructive-needs-confirm", () => {
  expect(DESTRUCTIVE_WORDS).toEqual(RULE_WORDS)
})
