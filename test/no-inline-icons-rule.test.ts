import { readFileSync } from "node:fs"
import { expect, test } from "vitest"

import { eskaisLinter } from "./helpers/eskais-lint"

const ERROR = "error"

const { lint } = eskaisLinter("eskais-icons-rule-", "tooling/oxlint-plugin-eskais/index.js")
const flaggedLines = (source: string) => {
  const diagnostics = lint({ "eskais/no-inline-icons": "error" }, source)
  return () => diagnostics().map(({ line }) => line)
}

const flagsIconComponent = flaggedLines(`export function CloseIcon() {
  return (
    <svg viewBox="0 0 24 24">
      <path d="M18 6 6 18M6 6l12 12" />
    </svg>
  )
}`)
test("flags an Icon component that draws its own <svg>", () => {
  expect(flagsIconComponent()).toEqual([3])
})

const flagsSvgUnder = flaggedLines(`const icon = (d: string) => <svg viewBox="0 0 24 24"><path d={d} /></svg>
export function Chevron() {
  return <svg viewBox="0 0 24 24" />
}
export const glyphs = { bold: <svg viewBox="0 0 24 24" /> }
export const Button = () => <button type="button">{icon("m6 9 6 6 6-6")}<svg /></button>`)
test("flags an <svg> under any name, in a helper, inline JSX or a map", () => {
  expect(flagsSvgUnder()).toEqual([1, 3, 5, 6])
})

const allowsLucideIcons = flaggedLines(`import { CheckIcon } from "lucide-react"
export function Done() {
  return <span><CheckIcon className="size-4" /></span>
}`)
test("allows lucide icons and other elements", () => {
  expect(allowsLucideIcons()).toEqual([])
})

const acceptsDisableComment = flaggedLines(`export function Spinner() {
  return (
    // oxlint-disable-next-line eskais/no-inline-icons -- an animated progress arc
    <svg viewBox="0 0 24 24" />
  )
}
export function Grip() {
  return (
    <span>
      {/* oxlint-disable-next-line eskais/no-inline-icons -- filled grip dots sized to the handle */}
      <svg viewBox="0 0 6 14" />
    </span>
  )
}`)
test("accepts a disable comment with a reason, in code and in JSX children", () => {
  expect(acceptsDisableComment()).toEqual([])
})

test("the repo's config runs it on the registry and on the apps", () => {
  const config = JSON.parse(readFileSync(".oxlintrc.json", "utf8")) as {
    overrides: { files: string[]; rules: Record<string, unknown> }[]
  }
  const covered = config.overrides
    .filter((override) => override.rules["eskais/no-inline-icons"] === ERROR)
    .flatMap((override) => override.files)
  expect(covered).toEqual(expect.arrayContaining(["registry/**", "apps/**"]))
})
