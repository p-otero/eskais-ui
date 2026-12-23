import { readFileSync } from "node:fs"
import { expect, test } from "vitest"

import { eskaisLinter } from "./helpers/eskais-lint"

const ERROR = "error"

const { lint } = eskaisLinter("eskais-scroll-area-rule-", "tooling/oxlint-plugin-eskais/index.js")
const flaggedLines = (source: string) => {
  const diagnostics = lint({ "eskais/scroll-area": "error" }, source)
  return () => diagnostics().map(({ line }) => line)
}

const flagsEveryOverflow = flaggedLines(`import { cn, cnState } from "@/lib/utils"
export const A = () => <div className="min-h-0 overflow-auto" />
export const B = ({ wide }: { wide: boolean }) => <div className={cn("flex", wide && "overflow-x-auto")} />
export const C = ({ className }: { className?: string }) => <div className={cnState("overflow-y-auto", className)} />
export const D = ({ x }: { x: string }) => <div className={\`\${x} overflow-scroll p-inline\`} />
export const E = () => <div className="overflow-x-scroll" />
export const F = () => <div className="max-h-80 overflow-y-scroll!" />`)
test("flags every overflow that scrolls, in a className, cn() and cnState() arguments and a template literal", () => {
  expect(flagsEveryOverflow()).toEqual([2, 3, 4, 5, 6, 7])
})

const flagsClassList = flaggedLines(`import { cva } from "class-variance-authority"
const listClassName = "max-h-80 overflow-y-auto"
const parts = ["flex", "md:overflow-auto"]
const look = cva(["fixed overflow-y-auto"], { variants: {} })
export { listClassName, parts, look }`)
test("flags a class list kept outside the JSX, in a const, an array or cva()", () => {
  expect(flagsClassList()).toEqual([2, 3, 4])
})

const leavesOverflowThat =
  flaggedLines(`export const A = () => <div className="overflow-hidden overflow-x-clip overflow-visible scroll-py-inline" />
export const B = () => <p>Content can overflow-auto here</p>
export const message = "an overflow-autofill is not a class"`)
test("leaves overflow that doesn't scroll and other classes alone", () => {
  expect(leavesOverflowThat()).toEqual([])
})

const acceptsDisableComment =
  flaggedLines(`// oxlint-disable-next-line eskais/scroll-area -- a floating list UI SDK caps
const listClassName = "overflow-y-auto"
export function Panel() {
  return (
    <section>
      {/* oxlint-disable-next-line eskais/scroll-area -- the page-level column scrolls like the window */}
      <main className="overflow-auto" />
    </section>
  )
}
export { listClassName }`)
test("accepts a disable comment with a reason, in code and in JSX children", () => {
  expect(acceptsDisableComment()).toEqual([])
})

test("the repo runs it on the registry except scroll-area.tsx and on every page a visitor sees; consumers get it as a warning", () => {
  const config = JSON.parse(readFileSync(".oxlintrc.json", "utf8")) as {
    overrides: { files: string[]; rules: Record<string, unknown> }[]
  }
  const on = config.overrides.filter((override) => override.rules["eskais/scroll-area"] === ERROR)
  expect(on.flatMap((override) => override.files)).toEqual(["registry/**", "apps/**"])
  const off = config.overrides.filter((override) => override.rules["eskais/scroll-area"] === "off")
  expect(off.flatMap((override) => override.files)).toEqual([
    "registry/ui/scroll-area.tsx",
    "apps/showcase/src/checks/**",
    "apps/showcase/src/perf/**",
  ])
  const consumer = JSON.parse(readFileSync("registry/rules/eskais-ui.oxlintrc.json", "utf8")) as {
    rules: Record<string, unknown>
  }
  expect(consumer.rules["eskais/scroll-area"]).toBe("warn")
})
