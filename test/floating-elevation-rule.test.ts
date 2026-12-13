import { expect, test } from "vitest"

import { eskaisLinter } from "./helpers/eskais-lint"

const { lint } = eskaisLinter("eskais-floating-elevation-rule-")
const flagged = (source: string, file?: string, options?: Record<string, unknown>) => {
  const diagnostics = lint({ "eskais/floating-elevation": options ? ["error", options] : "error" }, source, file)
  return () =>
    diagnostics().map(({ line, message }) => [
      line,
      /^(\S+) (?:on an in-page surface|is floating elevation)/.exec(message)?.[1],
    ])
}

const flagsFloatingElevation =
  flagged(`export const A = () => <div className="rounded-surface border bg-card p-inline shadow-floating" />
export const B = () => <Card className="surface-floating" />
export const C = () => <CardContent className="bg-floating backdrop-floating" />
export const D = () => <div data-slot="stat-tile" className="rounded-lg shadow-floating" />
export const E = () => <section data-slot="dashboard-panel" className={cn("p-inset-surface", "surface-floating")} />
export const F = () => <div className="absolute bg-card shadow-floating" />`)
test("flags floating elevation on cards, panels, stat tiles and page sections", () => {
  expect(flagsFloatingElevation()).toEqual([
    [1, "shadow-floating"],
    [2, "surface-floating"],
    [3, "bg-floating"],
    [4, "shadow-floating"],
    [5, "surface-floating"],
    [6, "shadow-floating"],
  ])
})

const flagsElementThat = flagged(`const panelClassName = "flex flex-col gap-items surface-floating"
export const A = () => <div className="p-inset-surface shadow-floating" />
export const B = () => <aside className={cn("rounded-lg", open && "md:shadow-floating")} />
export const C = () => <div className={\`grid \${wide ? "bg-floating" : ""}\`} />
export const D = () => <div className={panelClassName} />`)
test("flags it on an element that isn't placed above the page, in className, cn() and class constants", () => {
  expect(flagsElementThat()).toEqual([
    [1, "surface-floating"],
    [2, "shadow-floating"],
    [3, "md:shadow-floating"],
    [4, "bg-floating"],
  ])
})

const leavesFloatingParts = flagged(`export const A = () => <PopoverContent className="surface-floating p-inline" />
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
const text = "Use shadow-floating for popovers"`)
test("leaves floating parts, placed layers, lifted drags, prose and other utilities alone", () => {
  expect(leavesFloatingParts()).toEqual([])
})

const floatingSource = `export const A = () => <div className="grid gap-inline shadow-floating" />
export const B = () => <Bubble className="surface-floating" />`

const floatingPartFile = [
  flagged(floatingSource, "chart-tooltip.tsx"),
  flagged(floatingSource, "dropdown-menu.tsx"),
  flagged(floatingSource, "stat-card.tsx"),
  flagged(floatingSource, "stat-card.tsx", { components: ["Bubble"] }),
  flagged(floatingSource, "hint-bubble.tsx", { files: ["^hint-"] }),
] as const
test("a floating part's file and the components and files options allow it", () => {
  expect(floatingPartFile[0]()).toEqual([])
  expect(floatingPartFile[1]()).toEqual([])
  expect(floatingPartFile[2]()).toEqual([
    [1, "shadow-floating"],
    [2, "surface-floating"],
  ])
  expect(floatingPartFile[3]()).toEqual([[1, "shadow-floating"]])
  expect(floatingPartFile[4]()).toEqual([])
})

const pageSignalWins = flagged(
  `export const A = () => <div className="bg-card rounded-surface shadow-floating" />`,
  "popover-demo.tsx",
)
test("an in-page signal wins over a floating file", () => {
  expect(pageSignalWins()).toEqual([[1, "shadow-floating"]])
})
