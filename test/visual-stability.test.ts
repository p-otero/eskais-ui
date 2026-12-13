import { readFileSync } from "node:fs"
import { expect, test } from "vitest"

function fontFaces(css: string) {
  return [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].map((match) =>
    Object.fromEntries(
      match[1]!
        .split(";")
        .map((declaration) => declaration.trim())
        .filter(Boolean)
        .map((declaration) => {
          const at = declaration.indexOf(":")
          return [declaration.slice(0, at).trim(), declaration.slice(at + 1).trim()]
        }),
    ),
  )
}

test("the skill's Geist fallback faces are the ones the docs site measured and ships", () => {
  const site = fontFaces(readFileSync("apps/site/src/index.css", "utf8"))
  const skill = fontFaces(readFileSync("skills/eskais-perf/SKILL.md", "utf8"))
  expect(site.length).toBeGreaterThan(0)
  for (const face of site) expect(skill).toContainEqual(face)
  const families = new Set(skill.map((face) => face["font-family"]))
  expect([...families]).toEqual(['"Geist Fallback"', '"Geist Mono Fallback"', '"Inter Fallback"'])
})

test("the current top-level navigation link keeps the weight of the others, so its neighbours don't move", () => {
  const theme = readFileSync("registry/styles/theme.css", "utf8")
  const current = /@utility nav-current \{[^}]*font-weight: var\(--font-weight-medium, 500\)/.test(theme)
  expect(current).toBe(true)
  const menu = readFileSync("registry/ui/navigation-menu.tsx", "utf8")
  const item = /const navigationMenuItemClassName =\s*"([^"]*)"/.exec(menu)?.[1] ?? ""
  expect(item.split(" ")).toContain("font-medium")
  expect(menu).toContain("top: `${navigationMenuItemClassName} data-current:nav-current`")
})
