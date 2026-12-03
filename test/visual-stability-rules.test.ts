import { execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { afterAll, describe, expect, test } from "vitest"

const rules = [
  "no-layout-transition",
  "viewport-units",
  "no-hover-font-weight",
  "skeleton-line-height",
  "image-size",
  "no-mount-gate",
] as const
type Rule = (typeof rules)[number]

const dir = mkdtempSync(join(tmpdir(), "eskais-visual-stability-rules-"))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

function flaggedLines(rule: Rule, source: string) {
  writeFileSync(
    join(dir, ".oxlintrc.json"),
    JSON.stringify({
      plugins: [],
      jsPlugins: [resolve("tooling/oxlint-plugin-eskais/index.js").replaceAll("\\", "/")],
      categories: { correctness: "off" },
      rules: { [`eskais/${rule}`]: "error" },
    }),
  )
  writeFileSync(join(dir, "fixture.tsx"), source)
  let output: string
  try {
    output = execFileSync(
      process.execPath,
      [resolve("node_modules/oxlint/bin/oxlint"), "--format", "json", "fixture.tsx"],
      { cwd: dir, encoding: "utf8" },
    )
  } catch (error) {
    output = (error as { stdout: string }).stdout
  }
  const { diagnostics } = JSON.parse(output) as { diagnostics: { labels: { span: { line: number } }[] }[] }
  return diagnostics.map((diagnostic) => diagnostic.labels[0]?.span.line)
}

describe("eskais/no-layout-transition", () => {
  test("flags transition-all and a transition of a layout property, in JSX, cn() and a const", () => {
    expect(
      flaggedLines(
        "no-layout-transition",
        `import { cn } from "@/lib/utils"
export const A = () => <div className="transition-all duration-micro" />
export const B = () => <div className={cn("flex", "transition-[width] duration-panel")} />
const panel = "h-(--panel-height) transition-[height,opacity]"
const grid = "transition-[grid-template-rows]"
export const C = () => <div className="md:transition-[left,top]" />
export { grid, panel }`,
      ),
    ).toEqual([2, 3, 4, 5, 6])
  })

  test("leaves transitions of translate, scale, opacity and colours alone", () => {
    expect(
      flaggedLines(
        "no-layout-transition",
        `export const A = () => <div className="transition-[translate,width-auto] transition-colors transition-opacity" />
export const B = () => <div className="transition-[translate,scale,opacity] transition" />
export const note = "a transition-allowance is not a class"`,
      ),
    ).toEqual([])
  })

  test("accepts a disable comment with the reason, for motion a person asked for", () => {
    expect(
      flaggedLines(
        "no-layout-transition",
        `// oxlint-disable-next-line eskais/no-layout-transition -- the panel opens on a press
export const panel = "transition-[height]"`,
      ),
    ).toEqual([])
  })
})

describe("eskais/viewport-units", () => {
  test("flags 100vh, 100vw and the screen utilities", () => {
    expect(
      flaggedLines(
        "viewport-units",
        `export const A = () => <div className="h-screen" />
export const B = () => <div className="min-h-screen w-full" />
export const C = () => <div className="w-screen" />
export const D = () => <div style={{ height: "100vh" }} />
export const E = () => <div className="h-[calc(100vh-4rem)]" />`,
      ),
    ).toEqual([1, 2, 3, 4, 5])
  })

  test("leaves the dynamic and small viewport units alone", () => {
    expect(
      flaggedLines(
        "viewport-units",
        `export const A = () => <div className="h-dvh min-h-svh max-w-screen-md" style={{ height: "100dvh" }} />
export const note = "screen readers"`,
      ),
    ).toEqual([])
  })
})

describe("eskais/no-hover-font-weight", () => {
  test("flags a weight that changes on hover or focus", () => {
    expect(
      flaggedLines(
        "no-hover-font-weight",
        `export const A = () => <a className="hover:font-semibold" />
export const B = () => <a className="group-hover/item:font-bold" />
export const C = () => <a className="focus-visible:font-medium" />
export const D = () => <a className="md:hover:font-bold" />`,
      ),
    ).toEqual([1, 2, 3, 4])
  })

  test("leaves a fixed weight and colour changes alone", () => {
    expect(
      flaggedLines(
        "no-hover-font-weight",
        `export const A = () => <a className="font-medium hover:text-foreground hover:underline data-current:font-semibold" />`,
      ),
    ).toEqual([])
  })
})

describe("eskais/skeleton-line-height", () => {
  test("flags a text-line Skeleton with a fixed small height", () => {
    expect(
      flaggedLines(
        "skeleton-line-height",
        `import { Skeleton } from "@/components/ui/skeleton"
export const A = () => <Skeleton className="h-4 w-3/4" />
export const B = () => <Skeleton className="h-3 w-full" />
export const C = () => <Skeleton className={\`h-5 max-w-40\`} />`,
      ),
    ).toEqual([2, 3, 4])
  })

  test("leaves line-box skeletons, avatars, blocks and other elements alone", () => {
    expect(
      flaggedLines(
        "skeleton-line-height",
        `import { Skeleton, SkeletonLine } from "@/components/ui/skeleton"
export const A = () => <Skeleton className="h-lh w-20" />
export const B = () => <Skeleton className="size-8 rounded-full" />
export const C = () => <Skeleton className="h-40 w-full" />
export const D = () => <SkeletonLine className="w-1/2" />
export const E = () => <div className="h-4 w-full" />
export const F = () => <Skeleton className="h-4 w-4" />`,
      ),
    ).toEqual([])
  })
})

describe("eskais/image-size", () => {
  test("flags an img or ThemedImage with neither its size nor a sizing class", () => {
    expect(
      flaggedLines(
        "image-size",
        `import { ThemedImage } from "@/components/ui/themed-image"
export const A = () => <img src="/a.png" alt="" />
export const B = () => <img src="/a.png" alt="" width={640} />
export const C = () => <ThemedImage src="/a.png" alt="" className="rounded-surface" />`,
      ),
    ).toEqual([2, 3, 4])
  })

  test("leaves a sized image, an aspect box, a size utility and spread props alone", () => {
    expect(
      flaggedLines(
        "image-size",
        `export const A = () => <img src="/a.png" alt="" width={640} height={360} />
export const B = ({ className }: { className: string }) => <img src="/a.png" alt="" className={className} />
export const C = () => <img src="/a.png" alt="" className="aspect-video w-full" />
export const D = () => <img src="/a.png" alt="" className="size-full object-cover" />
export const E = (props: { src: string }) => <img alt="" {...props} />`,
      ),
    ).toEqual([])
  })
})

describe("eskais/no-mount-gate", () => {
  test("flags rendering nothing until mounted or hydrated", () => {
    expect(
      flaggedLines(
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
      ),
    ).toEqual([2, 6])
  })

  test("leaves other guards and a same-size fallback alone", () => {
    expect(
      flaggedLines(
        "no-mount-gate",
        `export function A({ open, mounted }: { open: boolean; mounted: boolean }) {
  if (!open) return null
  if (!mounted) return <div className="h-control" />
  return <div />
}`,
      ),
    ).toEqual([])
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
    const on = config.overrides.filter((override) => override.rules[`eskais/${rule}`] === "error")
    expect(on.flatMap((override) => override.files)).toEqual(expect.arrayContaining(["registry/**", "apps/**"]))
    expect(consumer.rules[`eskais/${rule}`]).toBe("warn")
  }
})
