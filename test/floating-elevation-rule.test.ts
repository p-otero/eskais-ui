import { expect, test } from "vitest"

import { eskaisLinter } from "./helpers/eskais-lint"

const { lint } = eskaisLinter("eskais-floating-elevation-rule-")
const flagged = (source: string, file?: string, options?: Record<string, unknown>) =>
  lint({ "eskais/floating-elevation": options ? ["error", options] : "error" }, source, file).map(
    ({ line, message }) => [line, /^(\S+) (?:on an in-page surface|is floating elevation)/.exec(message)?.[1]],
  )

test("flags floating elevation on cards, panels, stat tiles and page sections", () => {
  expect(
    flagged(`export const A = () => <div className="rounded-surface border bg-card p-inline shadow-floating" />
export const B = () => <Card className="surface-floating" />
export const C = () => <CardContent className="bg-floating backdrop-floating" />
export const D = () => <div data-slot="stat-tile" className="rounded-lg shadow-floating" />
export const E = () => <section data-slot="dashboard-panel" className={cn("p-inset-surface", "surface-floating")} />
export const F = () => <div className="absolute bg-card shadow-floating" />`),
  ).toEqual([
    [1, "shadow-floating"],
    [2, "surface-floating"],
    [3, "bg-floating"],
    [4, "shadow-floating"],
    [5, "surface-floating"],
    [6, "shadow-floating"],
  ])
})

test("flags it on an element that isn't placed above the page, in className, cn() and class constants", () => {
  expect(
    flagged(`const panelClassName = "flex flex-col gap-items surface-floating"
export const A = () => <div className="p-inset-surface shadow-floating" />
export const B = () => <aside className={cn("rounded-lg", open && "md:shadow-floating")} />
export const C = () => <div className={\`grid \${wide ? "bg-floating" : ""}\`} />
export const D = () => <div className={panelClassName} />`),
  ).toEqual([
    [1, "surface-floating"],
    [2, "shadow-floating"],
    [3, "md:shadow-floating"],
    [4, "bg-floating"],
  ])
})

test("leaves floating parts, placed layers, lifted drags, prose and other utilities alone", () => {
  expect(
    flagged(`export const A = () => <PopoverContent className="surface-floating p-inline" />
export const B = () => <DropdownMenuContent className="shadow-floating" />
export const C = () => <TooltipContent className="shadow-floating" />
export const D = () => <div className="fixed inset-x-0 bottom-0 surface-floating" />
export const E = () => <div className="absolute end-2 top-2 rounded-full shadow-floating" />
export const F = () => <div className="z-popover surface-floating" />
export const G = () => <div className="pointer-events-auto rounded-full shadow-floating" />
export const H = () => <div className="sr-only focus:fixed shadow-floating" />
export const I = () => <li className="rounded-lg data-moving:shadow-floating data-dragging:bg-floating" />
export const J = () => <p>Anything that floats uses surface-floating.</p>
export const K = () => <Card className="shadow-surface rounded-surface border-floating-border" />
const text = "Use shadow-floating for popovers"`),
  ).toEqual([])
})

test("a floating part's file and the components and files options allow it", () => {
  const source = `export const A = () => <div className="grid gap-inline shadow-floating" />
export const B = () => <Bubble className="surface-floating" />`
  expect(flagged(source, "chart-tooltip.tsx")).toEqual([])
  expect(flagged(source, "dropdown-menu.tsx")).toEqual([])
  expect(flagged(source, "stat-card.tsx")).toEqual([
    [1, "shadow-floating"],
    [2, "surface-floating"],
  ])
  expect(flagged(source, "stat-card.tsx", { components: ["Bubble"] })).toEqual([[1, "shadow-floating"]])
  expect(flagged(source, "hint-bubble.tsx", { files: ["^hint-"] })).toEqual([])
})

test("an in-page signal wins over a floating file", () => {
  expect(
    flagged(`export const A = () => <div className="bg-card rounded-surface shadow-floating" />`, "popover-demo.tsx"),
  ).toEqual([[1, "shadow-floating"]])
})
