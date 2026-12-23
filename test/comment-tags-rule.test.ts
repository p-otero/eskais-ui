import { readFileSync } from "node:fs"
import { expect, test } from "vitest"

import { eskaisLinter } from "./helpers/eskais-lint"

const { lint } = eskaisLinter("eskais-comment-tags-rule-", "tooling/oxlint-plugin-eskais/index.js")
const flaggedLines = (source: string) => {
  const diagnostics = lint({ "eskais/comment-tags": "error" }, source)
  return () => diagnostics().map(({ line }) => line)
}

const flagsNarrationSection = flaggedLines(`// Buttons
const size = 4 // the size in rem
/* the gap */
const gap = 2
function Row() {
  // render the row
  return <div>{/* the children */}</div>
}
export { Row, size, gap }`)
test("flags narration, section headers and trailing comments", () => {
  expect(flagsNarrationSection()).toEqual([1, 2, 3, 6, 7])
})

const allowsFourTags = flaggedLines(`// Workaround: WebKit 26 sizes a flex-1 child from its 0% basis, so the row
// sets an explicit min-width.
const a = 1
/* Spec: WAI-ARIA 1.2 gives a listbox option no accessible description. */
const b = 2
const c = 3 // Perf: one layer per blur; 142 → 26 on the glass board
// Security: the href comes from the app, never from a message.
const d = 4
export { a, b, c, d }`)
test("allows the four tags, in line and block comments, and their continuation lines", () => {
  expect(allowsFourTags()).toEqual([])
})

const allowsLicenseFor = flaggedLines(`import { useState } from "react"

/*
 * License: the layout CSS follows xterm.js's stylesheet.
 *
 * Copyright (c) 2017-2019, The xterm.js authors
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 */
const a = useState
// License: Geist Mono is under the SIL Open Font License.
const b = 2
// license: lowercase
const c = 3
export { a, b, c }`)
test("allows License: for a third-party notice, the whole block after it, and flags it in lower case", () => {
  expect(allowsLicenseFor()).toEqual([13])
})

const untaggedFirstLine = flaggedLines(`// The row sets a min-width.
// Workaround: WebKit 26.
const a = 1
// workaround: lowercase
const b = 2
export { a, b }`)
test("an untagged first line taints its whole block, a tag later in it doesn't count", () => {
  expect(untaggedFirstLine()).toEqual([1, 4])
})

const allowsSuppressionsTs = flaggedLines(`// oxlint-disable-next-line no-console -- the CLI prints its report
console.log(1)
// oxlint-disable-next-line no-console
console.log(2)
// @ts-expect-error -- the DOM lib lacks it
document.foo = 1
// @ts-expect-error
document.bar = 2
function List() {
  return (
    <ul>
      {/* oxlint-disable-next-line eskais/no-inline-icons -- a grip, not an icon */}
      <li />
    </ul>
  )
}
export { List }`)
test("allows suppressions and @ts-expect-error with a reason, flags them without one", () => {
  expect(allowsSuppressionsTs()).toEqual([3, 7])
})

const allowsToolDirectives = flaggedLines(`/*! (c) Someone, MIT */
/** @license MIT */
/// <reference types="vite/client" />
// prettier-ignore
const matrix = [1,0,0,1]
const lazy = /* @__PURE__ */ Object.freeze({})
const load = () => import(/* @vite-ignore */ "./x.js")
export { matrix, lazy, load }`)
test("allows tool directives and license headers", () => {
  expect(allowsToolDirectives()).toEqual([])
})

const allowsJsdocExported = flaggedLines(`/** Pixels per second. */
export const speed = 4
/** Milliseconds before the toast closes, 5000 by default. */
const duration = 5000
type Props = {
  /** Fires after the animation ends. */
  onDone?: () => void
}
interface Options {
  /** 0 to 1. */
  ratio: number
}
/** Clamps a ratio. */
function clamp(value: number) {
  /** the result */
  const result = Math.min(1, Math.max(0, value))
  return result
}
/** Renders the row. */
function Row(props: Props) {
  return <div />
}
/** Private helper. */
function helper() {}
export { duration, Row, clamp }
export type { Props, Options }`)
test("allows JSDoc on exported declarations and type members, flags it on private code", () => {
  expect(allowsJsdocExported()).toEqual([15, 23])
})

const allowsJsdocMembers = flaggedLines(`const counter = definePrimitive({
  api: (context) => {
    const options = {
      /** private */
      step: 1,
    }
    return {
      /** \`by\` counts from 0. */
      add(by: number) {
        return by + options.step
      },
    }
  },
  agent: { actions: (api) => ({ /** not the api */ add: api.add }) },
})
const short = definePrimitive({ api: () => ({ /** Resolves once saved. */ save: () => Promise.resolve() }) })
const named = definePrimitive({
  api: () => {
    const api = {
      /** Returns \`false\` while disarmed. */
      confirm: () => true,
    }
    return api
  },
})
export { counter, short, named }`)
test("allows JSDoc on the members of a primitive's api, not on other object literals", () => {
  expect(allowsJsdocMembers()).toEqual([4, 14])
})

const allowsJsdocMembersX = flaggedLines(`function createIndex() {
  return {
    /** The shown error after (\`1\`) or before (\`-1\`), or -1. */
    error: (direction: 1 | -1) => direction,
  }
}
export function createStore() {
  const api = { /** private */ size: 0 }
  return {
    /** Resolves once flushed. */
    flush: () => Promise.resolve(api.size),
  }
}
const createLater = () => ({ /** Milliseconds. */ delay: 5 })
function helper() {
  return { /** private factory */ value: 1 }
}
export { createIndex, createLater }`)
test("allows JSDoc on the members of an object an exported factory returns", () => {
  expect(allowsJsdocMembersX()).toEqual([8, 16])
})

const jsdocReachesDeclaration = flaggedLines(`/** Milliseconds, 200 by default. */
// oxlint-disable-next-line no-magic-numbers -- the dialog's duration token
export const delay = 200`)
test("JSDoc reaches its declaration through a suppression between them", () => {
  expect(jsdocReachesDeclaration()).toEqual([])
})

const typesInJavaScript = `// @ts-check
/** @typedef {{ at: number }} Cue */
/** @param {unknown} value @returns {value is Cue} */
const isCue = (value) => value !== null
/** Reads the cue. @param {unknown} value */
const read = (value) => (isCue(value) ? value.at : 0)
console.log(read(null))`
const allowsTypesInJavaScript = (() => {
  const diagnostics = lint({ "eskais/comment-tags": "error" }, typesInJavaScript, "file.js")
  return () => diagnostics().map(({ line }) => line)
})()
const flagsTypesInTypeScript = flaggedLines(typesInJavaScript)
test("allows JSDoc that only states a type, and only in a JavaScript file", () => {
  expect(allowsTypesInJavaScript()).toEqual([5])
  expect(flagsTypesInTypeScript()).toEqual([2, 3, 5])
})

const ignoresShebangJudges = [
  flaggedLines(`#!/usr/bin/env node
// Spec: a tagged comment under the shebang.
const a = 1
`),
  flaggedLines(`#!/usr/bin/env node
// Runs the check.
const a = 1
`),
] as const
test("ignores a shebang and judges the comment under it on its own", () => {
  expect(ignoresShebangJudges[0]()).toEqual([])
  expect(ignoresShebangJudges[1]()).toEqual([2])
})

test("the repo's config runs it everywhere but tests and the docs examples", () => {
  const config = JSON.parse(readFileSync(".oxlintrc.json", "utf8")) as {
    rules: Record<string, unknown>
    overrides: { files: string[]; rules: Record<string, unknown> }[]
  }
  expect(config.rules["eskais/comment-tags"]).toBe("error")
  const setting = (value: string) =>
    config.overrides
      .filter((override) => override.rules["eskais/comment-tags"] === value)
      .flatMap((override) => override.files)
  expect(setting("off")).toEqual(["test/**", "packages/*/test/**", "apps/site/src/examples/**"])
  expect(setting("error")).toEqual(["packages/app-sdk/**"])
  const last = (files: string) => config.overrides.findLastIndex((override) => override.files.includes(files))
  expect(last("packages/app-sdk/**")).toBeGreaterThan(last("packages/*/test/**"))
})
