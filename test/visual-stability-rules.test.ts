import { readFileSync } from "node:fs"
import { describe, expect, test } from "vitest"

import { eskaisLinter } from "./helpers/eskais-lint"

const ERROR = "error"

const rules = [
  "no-layout-transition",
  "viewport-units",
  "no-hover-font-weight",
  "skeleton-line-height",
  "image-size",
  "no-mount-gate",
] as const
type Rule = (typeof rules)[number]

const { lint } = eskaisLinter("eskais-visual-stability-rules-", "tooling/oxlint-plugin-eskais/index.js")
const flaggedLines = (rule: Rule, source: string) => {
  const diagnostics = lint({ [`eskais/${rule}`]: "error" }, source)
  return () => diagnostics().map(({ line }) => line)
}

describe("eskais/no-layout-transition", () => {
  const flagsTransitionAll = flaggedLines(
    "no-layout-transition",
    `import { cn } from "@/lib/utils"
export const A = () => <div className="transition-all duration-micro" />
export const B = () => <div className={cn("flex", "transition-[width] duration-panel")} />
const panel = "h-(--panel-height) transition-[height,opacity]"
const grid = "transition-[grid-template-rows]"
export const C = () => <div className="md:transition-[left,top]" />
export { grid, panel }`,
  )
  test("flags transition-all and a transition of a layout property, in JSX, cn() and a const", () => {
    expect(flagsTransitionAll()).toEqual([2, 3, 4, 5, 6])
  })

  const leavesTransitionsTranslate = flaggedLines(
    "no-layout-transition",
    `export const A = () => <div className="transition-[translate,width-auto] transition-colors transition-opacity" />
export const B = () => <div className="transition-[translate,scale,opacity] transition" />
export const note = "a transition-allowance is not a class"`,
  )
  test("leaves transitions of translate, scale, opacity and colours alone", () => {
    expect(leavesTransitionsTranslate()).toEqual([])
  })

  const acceptsDisableComment = flaggedLines(
    "no-layout-transition",
    `// oxlint-disable-next-line eskais/no-layout-transition -- the panel opens on a press
export const panel = "transition-[height]"`,
  )
  test("accepts a disable comment with the reason, for motion a person asked for", () => {
    expect(acceptsDisableComment()).toEqual([])
  })
})

describe("eskais/viewport-units", () => {
  const flags100vh100vw = flaggedLines(
    "viewport-units",
    `export const A = () => <div className="h-screen" />
export const B = () => <div className="min-h-screen w-full" />
export const C = () => <div className="w-screen" />
export const D = () => <div style={{ height: "100vh" }} />
export const E = () => <div className="h-[calc(100vh-4rem)]" />`,
  )
  test("flags 100vh, 100vw and the screen utilities", () => {
    expect(flags100vh100vw()).toEqual([1, 2, 3, 4, 5])
  })

  const leavesDynamicSmall = flaggedLines(
    "viewport-units",
    `export const A = () => <div className="h-dvh min-h-svh max-w-screen-md" style={{ height: "100dvh" }} />
export const note = "screen readers"`,
  )
  test("leaves the dynamic and small viewport units alone", () => {
    expect(leavesDynamicSmall()).toEqual([])
  })
})

describe("eskais/no-hover-font-weight", () => {
  const flagsWeightThat = flaggedLines(
    "no-hover-font-weight",
    `export const A = () => <a className="hover:font-semibold" />
export const B = () => <a className="group-hover/item:font-bold" />
export const C = () => <a className="focus-visible:font-medium" />
export const D = () => <a className="md:hover:font-bold" />`,
  )
  test("flags a weight that changes on hover or focus", () => {
    expect(flagsWeightThat()).toEqual([1, 2, 3, 4])
  })

  const leavesFixedWeight = flaggedLines(
    "no-hover-font-weight",
    `export const A = () => <a className="font-medium hover:text-foreground hover:underline data-current:font-semibold" />`,
  )
  test("leaves a fixed weight and colour changes alone", () => {
    expect(leavesFixedWeight()).toEqual([])
  })
})

describe("eskais/skeleton-line-height", () => {
  const flagsTextLine = flaggedLines(
    "skeleton-line-height",
    `import { Skeleton } from "@/components/ui/skeleton"
export const A = () => <Skeleton className="h-4 w-3/4" />
export const B = () => <Skeleton className="h-3 w-full" />
export const C = () => <Skeleton className={\`h-5 max-w-40\`} />`,
  )
  test("flags a text-line Skeleton with a fixed small height", () => {
    expect(flagsTextLine()).toEqual([2, 3, 4])
  })

  const leavesLineBox = flaggedLines(
    "skeleton-line-height",
    `import { Skeleton, SkeletonLine } from "@/components/ui/skeleton"
export const A = () => <Skeleton className="h-lh w-20" />
export const B = () => <Skeleton className="size-8 rounded-full" />
export const C = () => <Skeleton className="h-40 w-full" />
export const D = () => <SkeletonLine className="w-1/2" />
export const E = () => <div className="h-4 w-full" />
export const F = () => <Skeleton className="h-4 w-4" />`,
  )
  test("leaves line-box skeletons, avatars, blocks and other elements alone", () => {
    expect(leavesLineBox()).toEqual([])
  })
})

describe("eskais/image-size", () => {
  const flagsImgThemedimage = flaggedLines(
    "image-size",
    `import { ThemedImage } from "@/components/ui/themed-image"
export const A = () => <img src="/a.png" alt="" />
export const B = () => <img src="/a.png" alt="" width={640} />
export const C = () => <ThemedImage src="/a.png" alt="" className="rounded-surface" />`,
  )
  test("flags an img or ThemedImage with neither its size nor a sizing class", () => {
    expect(flagsImgThemedimage()).toEqual([2, 3, 4])
  })

  const leavesSizedImage = flaggedLines(
    "image-size",
    `export const A = () => <img src="/a.png" alt="" width={640} height={360} />
export const B = ({ className }: { className: string }) => <img src="/a.png" alt="" className={className} />
export const C = () => <img src="/a.png" alt="" className="aspect-video w-full" />
export const D = () => <img src="/a.png" alt="" className="size-full object-cover" />
export const E = (props: { src: string }) => <img alt="" {...props} />`,
  )
  test("leaves a sized image, an aspect box, a size utility and spread props alone", () => {
    expect(leavesSizedImage()).toEqual([])
  })
})

describe("eskais/no-mount-gate", () => {
  const flagsRenderingNothing = flaggedLines(
    "no-mount-gate",
    `export function A({ mounted }: { mounted: boolean }) {
  if (!mounted) return null
  return <div />
}
export function B({ isHydrated }: { isHydrated: boolean }) {
  if (!isHydrated) {
    return null
  }
  return <div />
}`,
  )
  test("flags rendering nothing until mounted or hydrated", () => {
    expect(flagsRenderingNothing()).toEqual([2, 6])
  })

  const leavesOtherGuards = flaggedLines(
    "no-mount-gate",
    `export function A({ open, mounted }: { open: boolean; mounted: boolean }) {
  if (!open) return null
  if (!mounted) return <div className="h-control" />
  return <div />
}`,
  )
  test("leaves other guards and a same-size fallback alone", () => {
    expect(leavesOtherGuards()).toEqual([])
  })
})

test("the repo runs every rule on the registry and the apps, and consumers get them as warnings", () => {
  const config = JSON.parse(readFileSync(".oxlintrc.json", "utf8")) as {
    overrides: { files: string[]; rules: Record<string, unknown> }[]
  }
  const consumer = JSON.parse(readFileSync("registry/rules/eskais-ui.oxlintrc.json", "utf8")) as {
    rules: Record<string, unknown>
  }
  for (const rule of rules) {
    const on = config.overrides.filter((override) => override.rules[`eskais/${rule}`] === ERROR)
    expect(on.flatMap((override) => override.files)).toEqual(expect.arrayContaining(["registry/**", "apps/**"]))
    expect(consumer.rules[`eskais/${rule}`]).toBe("warn")
  }
})
