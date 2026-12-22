import { describe, expect, test } from "vitest"

import { findingMessage, FindingKind } from "../src/agent-check"
import {
  importRule,
  isWarning,
  partStyleProblems,
  reexportsOf,
  sdkImportProblems,
  Severity,
  sourceProblems,
  type Problem,
} from "../src/checks"
import { failures } from "../src/validate"

const allowed = importRule(["@/components/"], new Set(["react"]))

function listed(problems: Problem[]) {
  return problems.map(
    ({ line, column, rule, severity }) => `${line}:${column} ${rule}${severity === Severity.warning ? " warning" : ""}`,
  )
}

const rules = (source: string, file = "screen.tsx") => listed(sourceProblems(file, source, allowed))
const styles = (source: string, file = "screen.tsx", outsideParts = false) =>
  listed(partStyleProblems(file, source, outsideParts))

function screen(...lines: string[]) {
  return ["export default function Screen() {", ...lines, "}"].join("\n")
}

describe("network references", () => {
  test("an optional call, an alias, a global's fetch and sendBeacon are warnings", () => {
    const source = [
      "void fetch?.(url)",
      "const get = fetch",
      "const bound = window.fetch.bind(window)",
      "const call = globalThis.fetch",
      "navigator.sendBeacon(url, body)",
      "const client = createClient({ fetch })",
    ].join("\n")
    expect(rules(source)).toEqual([
      "1:6 no-network warning",
      "2:13 no-network warning",
      "3:15 no-network warning",
      "4:14 no-network warning",
      "5:11 no-network warning",
      "6:31 no-network warning",
    ])
  })

  test("a call stays an error, and XMLHttpRequest, WebSocket and EventSource too", () => {
    const source = [
      "void fetch(url)",
      "void window.fetch(url)",
      "new XMLHttpRequest()",
      "new WebSocket(url)",
      "new EventSource(url)",
    ].join("\n")
    expect(rules(source)).toEqual([
      "1:6 no-network",
      "2:13 no-network",
      "3:5 no-network",
      "4:5 no-network",
      "5:5 no-network",
    ])
  })

  test("a property, an object key, a type query, a prop and another name are not", () => {
    const source = [
      "query.fetch",
      "const options = { fetch: false, refetch: true }",
      "type Fetch = typeof fetch",
      "type Options = { fetch?: boolean }",
      "const element = <Table fetch={rows} />",
      "refetch()",
      "if (fetch === undefined) prefetching()",
    ].join("\n")
    expect(rules(source)).toEqual(["7:5 no-network warning"])
  })

  test("in a comment, a string or JSX text, nothing is reported", () => {
    const source = screen(
      "  // fetch?.(url), const f = fetch, navigator.sendBeacon(url)",
      '  const help = "window.fetch or navigator.sendBeacon"',
      "  const sample = `const f = fetch`",
      "  return <Code>fetch?.() and window.fetch and sendBeacon</Code>",
    )
    expect(rules(source)).toEqual([])
  })

  test("the message says what reached the network", () => {
    const [beacon, alias] = sourceProblems("screen.tsx", "navigator.sendBeacon(url)\nconst f = window . fetch", allowed)
    expect(beacon?.message).toBe("navigator.sendBeacon sends a request; a mockup is one offline file")
    expect(alias?.message).toBe(
      "window.fetch reaches fetch without calling it here, so the network check can't follow it; a mockup is one offline file",
    )
  })
})

describe("controls created without JSX", () => {
  test("createElement and the JSX runtime with a control's tag are warnings", () => {
    const source = [
      'document.createElement("button")',
      "createElement('input', { type: 'text' })",
      "React.createElement(`select`)",
      'jsx("textarea", {})',
      'jsxs("button", { children: [] })',
    ].join("\n")
    expect(rules(source)).toEqual([
      "1:10 bare-control warning",
      "2:1 bare-control warning",
      "3:7 bare-control warning",
      "4:1 bare-control warning",
      "5:1 bare-control warning",
    ])
    expect(sourceProblems("screen.tsx", 'createElement("button")', allowed)[0]?.message).toBe(
      "a bare button created without JSX is invisible to agents and unstyled; use the project's own control part",
    )
  })

  test("another tag, a component or a tag held in a variable is not", () => {
    expect(rules('createElement("div")\ncreateElement(Button)\ncreateElement(tag)\nmyjsx("button")')).toEqual([])
  })

  test("in a comment, a string or JSX text, nothing is reported", () => {
    const source = screen(
      '  // document.createElement("button")',
      "  const help = 'createElement(\"input\")'",
      '  return <p>React.createElement("button")</p>',
    )
    expect(rules(source)).toEqual([])
  })
})

describe("re-exports", () => {
  test("a re-export from a package the project doesn't declare is a warning", () => {
    const source = [
      'export { pad } from "left-pad"',
      'export * from "lodash"',
      'export * as dates from "date-fns"',
      'export type { Props } from "other"',
    ].join("\n")
    expect(rules(source)).toEqual([
      "1:1 import-specifier warning",
      "2:1 import-specifier warning",
      "3:1 import-specifier warning",
      "4:1 import-specifier warning",
    ])
  })

  test("a re-export from an alias, a relative path or a dependency is not", () => {
    const source = [
      'export { Button } from "@/components/ui/button"',
      'export * from "./fixtures"',
      'export { useState } from "react"',
      'export const name = "left-pad"',
    ].join("\n")
    expect(rules(source)).toEqual([])
  })

  test("in a comment, a string or JSX text, nothing is read", () => {
    const source = [
      '// export { pad } from "left-pad"',
      "const code = 'export * from \"lodash\"'",
      'const page = <p>export * from "lodash"</p>',
    ].join("\n")
    expect(rules(source)).toEqual([])
    expect(reexportsOf(source)).toEqual([])
  })

  test("a re-export from a private @ui-sdk path is a warning; an import stays an error", () => {
    const source = 'import { a } from "@ui-sdk/react/internal/a"\nexport { b } from "@ui-sdk/react/internal/b"\n'
    expect(listed(sdkImportProblems("screen.tsx", source, new Set(["@ui-sdk/react/dialog"])))).toEqual([
      "1:1 sdk-subpath",
      "2:1 sdk-subpath warning",
    ])
  })
})

describe("palette colours and arbitrary values", () => {
  test("a palette colour is a warning, with its variants and opacity", () => {
    const source = screen(
      '  return <div className="bg-red-500 hover:text-slate-700/50 border-x-zinc-200 dark:!ring-sky-950" />',
    )
    expect(styles(source)).toEqual([
      "2:26 shadcn/no-raw-colors warning",
      "2:37 shadcn/no-raw-colors warning",
      "2:61 shadcn/no-raw-colors warning",
      "2:79 shadcn/no-raw-colors warning",
    ])
  })

  test("theme tokens and tone names are not palette colours", () => {
    const source = screen(
      '  return <div className="bg-primary text-muted-foreground bg-violet text-success-soft-foreground ring-red-50x" />',
    )
    expect(styles(source)).toEqual([])
  })

  test("the other arbitrary values are warnings; a colour one is a raw colour", () => {
    const source = screen('  return <div className="z-[5] duration-[250ms] shadow-[0_1px_2px_black] border-[#fff]" />')
    expect(styles(source)).toEqual([
      "2:26 shadcn/no-arbitrary-values warning",
      "2:32 shadcn/no-arbitrary-values warning",
      "2:49 shadcn/no-arbitrary-values warning",
      "2:74 shadcn/no-raw-colors",
    ])
  })

  test("in parts/ a raw colour and an arbitrary size stay errors; in the screen they are warnings", () => {
    const source = screen('  return <div className="bg-white w-[13px]" />')
    expect(styles(source, "parts/card.tsx")).toEqual(["2:26 shadcn/no-raw-colors", "2:35 shadcn/no-arbitrary-values"])
    expect(styles(source, "screen.tsx", true)).toEqual([
      "2:26 shadcn/no-raw-colors warning",
      "2:35 shadcn/no-arbitrary-values warning",
    ])
  })

  test("in a comment or JSX text, nothing is reported", () => {
    const source = screen(
      "  // bg-red-500 w-[13px] bg-white",
      "  /* text-slate-700 z-[5] */",
      "  return <p>Use bg-red-500, w-[13px] or bg-white</p>",
    )
    expect(styles(source, "parts/card.tsx")).toEqual([])
  })
})

describe("destructive controls", () => {
  test("a destructive word later in the name, or a possibly destructive verb, is a warning that names the word", () => {
    expect(
      findingMessage({ kind: FindingKind.possiblyUnconfirmed, control: '<button> "Bulk delete"', word: "delete" }),
    ).toBe(
      '<button> "Bulk delete" may be destructive ("delete" in its name) and has no data-agent-confirm: if it destroys something, add data-agent-confirm="<what it does>", or use ConfirmDialog or ConfirmButton',
    )
  })
})

describe("--strict", () => {
  const outcome = {
    problems: [
      { file: "screen.tsx", line: 2, column: 1, rule: "type", message: "TS2322" },
      { file: "screen.tsx", line: 3, column: 1, rule: "no-network", message: "fetch", severity: Severity.warning },
    ],
    warnings: ["the agent check needs Chrome; skipped"],
  }

  test("without it, only errors fail the run", () => {
    expect(failures(outcome, "screen.tsx", false).map(({ rule }) => rule)).toEqual(["type"])
  })

  test("with it, every warning is an error, one without a place on the screen", () => {
    const failed = failures(outcome, "screen.tsx", true)
    expect(failed.map(({ rule, line }) => `${line} ${rule}`)).toEqual(["2 type", "3 no-network", "1 warning"])
    expect(failed.some(isWarning)).toBe(false)
  })
})
