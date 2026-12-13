import { expect, test } from "vitest"

import { eskaisLinter } from "./helpers/eskais-lint"

const { lint } = eskaisLinter("spacing-rule-", "node_modules/@p-otero/oxlint-rules/dist/plugin.js")
const flagged = (source: string) => {
  const diagnostics = lint({ "p-otero/spacing-tokens": "error" }, source)
  return () => diagnostics().map(({ message }) => /^"([^"]+)"/.exec(message)?.[1])
}

const flagsNumericSpacing = flagged(`
      import { cva } from "class-variance-authority"
      import { cn } from "@/lib/utils"
      const button = cva("flex gap-2", { variants: { size: { sm: "py-1.5" } } })
      const merged = cn("mt-4", true && "-mx-1")
      const template = \`\${merged} space-y-3 inset-x-2\`
      export const A = () => <div className="p-3 top-5 scroll-py-1">{button()}{template}</div>
    `)
test("flags numeric spacing in strings, cn and cva arguments, and template literals", () => {
  expect(flagsNumericSpacing()).toEqual([
    "gap-2",
    "py-1.5",
    "mt-4",
    "-mx-1",
    "space-y-3",
    "inset-x-2",
    "p-3",
    "top-5",
    "scroll-py-1",
  ])
})

const flagsVariantPrefixed = flagged(
  `export const c = "md:gap-2 data-[state=open]:px-1 group-data-collapsed/x:pb-2 [&>svg~*]:ps-7 !p-2 p-3!"`,
)
test("flags variant-prefixed and important utilities", () => {
  expect(flagsVariantPrefixed()).toEqual([
    "md:gap-2",
    "data-[state=open]:px-1",
    "group-data-collapsed/x:pb-2",
    "[&>svg~*]:ps-7",
    "!p-2",
    "p-3!",
  ])
})

const allowsRoleTokens = flagged(
  `export const c = "gap-items md:gap-inline px-inset-chip p-inset-surface p-0 m-0 -mt-px gap-px size-4 h-2 w-0.5 top-1/2 translate-y-0.5 start-(--item-padding-x) -mx-(--item-padding-x)"`,
)
test("allows role tokens, zero, px, sizes, fractions and variables", () => {
  expect(allowsRoleTokens()).toEqual([])
})

const ignoresImportSources = flagged(`
      import "./p-2"
      // oxlint-disable-next-line p-otero/spacing-tokens -- half the arrow's size, so it overlaps the edge
      export const arrow = "data-[side=top]:-bottom-1.5"
    `)
test("ignores import sources and accepts a disable comment with a reason", () => {
  expect(ignoresImportSources()).toEqual([])
})
