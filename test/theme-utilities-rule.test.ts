import { readFileSync } from "node:fs"
import { expect, test } from "vitest"

import { tableFile, themeUtilitiesSource } from "../tooling/sync-theme-utilities"
import { eskaisLinter } from "./helpers/eskais-lint"

const { lint, fix } = eskaisLinter("eskais-theme-utilities-rule-")
const rules = { "eskais/theme-utilities": "error" }
const flagged = (source: string) => {
  const diagnostics = lint(rules, source)
  return () => diagnostics().map(({ line, message }) => [line, /^"([^"]+)"/.exec(message)?.[1]])
}

const everyForm = flagged(`import { cn, cnState } from "@/lib/utils"
import { cva } from "class-variance-authority"
export const A = () => <div className="p-inset-item gap-inline" />
export const B = ({ x }: { x: string }) => <div className={cn("md:!p-inset-chip", \`\${x} hover:m-inset-item\`)} />
export const C = () => <div className={cnState("-px-inset-item", "pt-inset-chip!")} />
const look = cva("flex", { variants: { size: { sm: "rounded-inline", md: "z-items" } } })
const panelClassName = "p-micro"
export { look, panelClassName }`)
const realUtilities = flagged(`import { cn } from "@/lib/utils"
export const A = () => (
  <div
    data-slot="list-group"
    className={cn("-mx-inline px-inset-item py-inset-chip p-inset-surface gap-x-items rounded-surface", "bg-info-soft/50 text-muted-foreground z-sticky duration-micro md:px-control-x")}
  />
)
export const name = "filter-panel"
export const message = "use p-inset-item"`)
const allowed = lint(
  { "eskais/theme-utilities": ["error", { allow: ["p-inset-item"] }] },
  `export const A = () => <div className="p-inset-item" />`,
)
const shorthands = lint(
  rules,
  `export const A = () => <div className="p-inset-item" />
export const B = () => <div className="m-inset-chip" />`,
)
const fixedShorthand = fix(rules, `export const A = () => <div className="flex md:!p-inset-item gap-items" />\n`)

test("the table of theme utilities matches what theme.css and Tailwind generate", async () => {
  expect(readFileSync(tableFile, "utf8")).toBe(await themeUtilitiesSource())
}, 60_000)

test("flags a theme token on a root it has no utility for, in every form", () => {
  expect(everyForm()).toEqual([
    [3, "p-inset-item"],
    [4, "md:!p-inset-chip"],
    [4, "hover:m-inset-item"],
    [5, "-px-inset-item"],
    [5, "pt-inset-chip!"],
    [6, "rounded-inline"],
    [6, "z-items"],
    [7, "p-micro"],
  ])
})

test("leaves real utilities, other strings and allowed classes alone", () => {
  expect(realUtilities()).toEqual([])
  expect(allowed()).toEqual([])
})

test("names the utilities that exist, and fixes a shorthand to both axes", () => {
  const [shorthand, other] = shorthands()
  expect(shorthand?.message).toContain('write "px-inset-item py-inset-item"')
  expect(other?.message).toContain("the theme has inset-chip only as px-inset-chip, py-inset-chip")
  expect(fixedShorthand()).toBe(
    `export const A = () => <div className="flex md:!px-inset-item md:!py-inset-item gap-items" />\n`,
  )
})
