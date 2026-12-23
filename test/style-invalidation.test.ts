import { readdirSync, readFileSync } from "node:fs"
import { expect, test } from "vitest"

const compoundStarts = new Set([".", "#", "&"])
const CHILDREN = "*"

// Perf: Chrome schedules a `:has()` that isn't in the styled element's own compound from the document root, keyed by
// the features of that compound. With only an attribute name there (`[data-slot=…]`), any DOM change anywhere restyles
// every element carrying it: on the showcase home page, 11,400 elements and 40 ms per text change. A class keeps the
// invalidation to the elements that have it.
const allowed = new Map([
  [
    ':has([aria-modal="true"]) > :not(:has([aria-modal]), [aria-modal])',
    "in @media print only: Chrome builds a sheet's invalidation sets from the rules whose media match, so on screen it adds none",
  ],
  [
    ':where(:root:has(#eskais-liquid-lens)) [data-theme="liquid"]',
    "only a theme scope's root carries data-theme, so the root's invalidation reaches a handful of elements",
  ],
  [
    ':where(:root:has(#eskais-liquid-lens)) [data-material="liquid"]',
    "only MobileNav's glass layer carries data-material",
  ],
  [
    ':root:has([data-slot="page-assistant-panel"]) [data-assistant-room]',
    "only the page's root carries data-assistant-room",
  ],
  [':root:has([data-slot="toast"]) [data-assistant-panel]', "only the assistant's panel carries data-assistant-panel"],
])

const sourceFiles = readdirSync("registry", { recursive: true, encoding: "utf8" })
  .filter((file) => /\.(tsx?|css)$/.test(file))
  .map((file) => `registry/${file.replaceAll("\\", "/")}`)

function splitTopLevel(text: string, separators: string) {
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let index = 0; index < text.length; index++) {
    const char = text[index]!
    if (char === "(" || char === "[") depth++
    else if (char === ")" || char === "]") depth--
    else if (depth === 0 && separators.includes(char)) {
      parts.push(text.slice(start, index))
      start = index + 1
    }
  }
  parts.push(text.slice(start))
  return parts
}

/** The compound a selector styles, when a `:has()` sits outside it; otherwise undefined. */
function nonSubjectHasCompound(selector: string) {
  const compounds = splitTopLevel(selector.trim(), " >~+").filter(Boolean)
  const subject = compounds.at(-1) ?? ""
  return compounds.slice(0, -1).some((compound) => compound.includes(":has(")) ? subject : undefined
}

function classOrIdOf(compound: string) {
  let depth = 0
  for (const char of compound) {
    if (char === "(" || char === "[") depth++
    else if (char === ")" || char === "]") depth--
    else if (depth === 0 && compoundStarts.has(char)) return true
  }
  return false
}

/** The selector a Tailwind class builds, from its variants, with `.c` for the class itself. */
function tailwindSelector(token: string) {
  const variants = splitTopLevel(token, ":").slice(0, -1)
  let selector = ".c"
  for (const variant of variants) {
    const arbitrary = variant.match(/^(not-)?has-\[(.*)\]$/)
    const named = variant.match(/^(not-)?has-[a-z]/)
    if (arbitrary) {
      const has = `:has(${arbitrary[2]!.replaceAll("_", " ")})`
      selector += arbitrary[1] ? `:not(${has})` : has
    } else if (named) selector += named[1] ? ":not(:has(*))" : ":has(*)"
    else if (variant === CHILDREN) selector += " > *"
    else if (variant === "**") selector += " *"
    else if (variant.startsWith("[") && variant.includes("&"))
      selector = variant.slice(1, -1).replaceAll("_", " ").replaceAll("&", selector)
  }
  return selector
}

function selectorsIn(file: string) {
  const source = readFileSync(file, "utf8")
  if (file.endsWith(".css")) {
    const preludes = source.replaceAll(/\/\*[\s\S]*?\*\//g, "").match(/[^{};]+(?=\{)/g) ?? []
    return preludes.flatMap((prelude) => splitTopLevel(prelude, ",")).map((selector) => selector.trim())
  }
  // Perf: whole runs first, then the test: a pattern that looks for has- inside a run is quadratic in the run's length,
  // and the voice model's base64 is one run of 1.1 MB.
  return (source.match(/[^\s"'`]+/g) ?? [])
    .filter((token) => token.includes("has-") || token.includes(":has("))
    .map(tailwindSelector)
}

test("tailwindSelector builds the selectors Tailwind writes for has variants", () => {
  expect(nonSubjectHasCompound(tailwindSelector("has-[>[data-slot=x]]:[&>[data-slot=y]]:ps-4"))).toBe("[data-slot=y]")
  expect(nonSubjectHasCompound(tailwindSelector("has-[>[data-slot=x]]:gap-4"))).toBeUndefined()
  expect(nonSubjectHasCompound(tailwindSelector("[&_li:has(>[data-slot=x])]:list-none"))).toBeUndefined()
  expect(nonSubjectHasCompound(tailwindSelector("group-has-data-open/pill:opacity-100"))).toBeUndefined()
  expect(nonSubjectHasCompound(":has([data-filled]) > &")).toBe("&")
})

test("no :has() outside the styled compound turns a DOM change into a page-wide restyle", () => {
  const offenders = sourceFiles.flatMap((file) =>
    selectorsIn(file)
      .filter((selector) => {
        const subject = nonSubjectHasCompound(selector)
        return subject !== undefined && !classOrIdOf(subject) && !allowed.has(selector)
      })
      .map((selector) => `${file}: ${selector}`),
  )
  expect(offenders).toEqual([])
})
