import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { afterAll, describe, expect, test } from "vitest"

import { classesText, classStrings, unknownClasses } from "../src/classes"
import { findProject } from "../src/project"

const repo = process.cwd()
const root = mkdtempSync(join(repo, "apps", "showcase", ".mockup-classes-"))
afterAll(() => rmSync(root, { recursive: true, force: true }))

mkdirSync(join(root, "src", "components"), { recursive: true })
writeFileSync(
  join(root, "src", "index.css"),
  `@import "tailwindcss";\n${readFileSync(join(repo, "registry", "styles", "theme.css"), "utf8")}\n.legacy-card { color: red; }\n`,
)
writeFileSync(join(root, "tsconfig.json"), JSON.stringify({ compilerOptions: { paths: { "@/*": ["./src/*"] } } }))
writeFileSync(
  join(root, "components.json"),
  JSON.stringify({ tailwind: { css: "src/index.css" }, aliases: { components: "@/components" } }),
)
writeFileSync(
  join(root, "src", "components", "panel.tsx"),
  `import { cn } from "@/lib/utils"
import { cva } from "class-variance-authority"

export function Panel({ open, tone }: { open: boolean; tone: string }) {
  return (
    <section data-slot="list-group" className="p-inset-item gap-items legacy-card group/panel flex">
      <div className={cn("hovr:bg-muted", open === "top" && "pt-group", \`rounded-surface \${tone} itms-center\`)} />
    </section>
  )
}

const look = cva("flex", { variants: { size: { sm: "rounded-huge" } }, defaultVariants: { size: "sm" } })
const titleClassName = "text-title-sm md:p-inset-chip!"
export const label = "p-inset-item in prose"
export { look, titleClassName }
`,
)

describe("classStrings", () => {
  test("reads class attributes, merge-function arguments, cva variants and class-named variables", () => {
    const source = readFileSync(join(root, "src", "components", "panel.tsx"), "utf8")
    const texts = classStrings(source).map(({ text }) => text)
    expect(texts).toEqual([
      "p-inset-item gap-items legacy-card group/panel flex",
      "hovr:bg-muted",
      "pt-group",
      "rounded-surface ",
      " itms-center",
      "flex",
      "rounded-huge",
      "sm",
      "text-title-sm md:p-inset-chip!",
    ])
  })

  test("skips comments, regular expressions and JSX closing tags", () => {
    const source = `// className="p-1"\nconst pattern = /className="(x)"/\nexport const A = () => <div className="flex"></div>\n`
    expect(classStrings(source).map(({ text }) => text)).toEqual(["flex"])
  })
})

describe("unknownClasses", () => {
  test("lists every class the project's Tailwind generates no CSS for, with file, line and a suggestion", async () => {
    const project = findProject({ cwd: root })
    const outcome = await unknownClasses(project, [], root, [])
    expect(outcome.files).toBe(1)
    expect(outcome.unknown.map(({ file, line, className, suggestion }) => [file, line, className, suggestion])).toEqual(
      [
        ["src/components/panel.tsx", 6, "p-inset-item", "px-inset-item py-inset-item"],
        ["src/components/panel.tsx", 7, "hovr:bg-muted", "hover:bg-muted"],
        ["src/components/panel.tsx", 7, "itms-center", "items-center"],
        ["src/components/panel.tsx", 12, "rounded-huge", null],
        ["src/components/panel.tsx", 13, "md:p-inset-chip!", "md:px-inset-chip! md:py-inset-chip!"],
      ],
    )
    expect(classesText(outcome)).toContain(
      "src/components/panel.tsx:6:48  p-inset-item  (did you mean px-inset-item py-inset-item?)",
    )
    const allowed = await unknownClasses(project, ["src"], root, ["rounded-huge", "itms-center"])
    expect(allowed.unknown.map(({ className }) => className)).toEqual([
      "p-inset-item",
      "hovr:bg-muted",
      "md:p-inset-chip!",
    ])
  }, 60_000)
})
