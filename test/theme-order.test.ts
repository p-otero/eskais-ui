import { readFileSync } from "node:fs"

import { describe, expect, test } from "vitest"

const COMMA = ","
const DOT = "."

type Declaration = { name: string; value: string; important: boolean }
type Rule = { selector: string; declarations: Declaration[]; order: number }
type Sheet = { rules: Rule[] }

const read = (file: string) => readFileSync(`registry/styles/${file}`, "utf8").replaceAll(/\/\*[\s\S]*?\*\//g, "")

function closing(text: string, open: number) {
  let depth = 0
  for (let index = open; index < text.length; index++) {
    if (text[index] === "{") depth++
    if (text[index] === "}" && --depth === 0) return index
  }
  return text.length
}

function declarationsOf(body: string): Declaration[] {
  return [...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map(([, name = "", raw = ""]) => ({
    name,
    value: raw
      .replace(/\s*!important\s*$/, "")
      .replaceAll(/\s+/g, " ")
      .trim(),
    important: /!important\s*$/.test(raw),
  }))
}

/** The custom properties of every rule that applies to a page in the dark colour scheme, in source order. */
function parse(css: string, sheet: Sheet, darkSystem: boolean) {
  let index = 0
  while (index < css.length) {
    const open = css.indexOf("{", index)
    if (open === -1) return
    const prelude = css
      .slice(index, open)
      .replace(/^[\s;}]+/, "")
      .trim()
    const end = closing(css, open)
    const body = css.slice(open + 1, end)
    index = end + 1
    if (prelude.startsWith("@media")) {
      if (prelude === "@media (prefers-color-scheme: dark)" && darkSystem) parse(body, sheet, darkSystem)
    } else if (!prelude.startsWith("@") && prelude !== "") {
      sheet.rules.push({ selector: prelude, declarations: declarationsOf(body), order: sheet.rules.length })
    }
  }
}

function balancedArguments(selector: string, at: number) {
  let depth = 0
  for (let index = at; index < selector.length; index++) {
    if (selector[index] === "(") depth++
    if (selector[index] === ")" && --depth === 0) return index
  }
  return selector.length
}

function splitList(list: string) {
  const parts = [""]
  let depth = 0
  for (const char of list) {
    if (char === "(" || char === "[") depth++
    if (char === ")" || char === "]") depth--
    if (char === COMMA && depth === 0) parts.push("")
    else parts[parts.length - 1] += char
  }
  return parts.map((part) => part.trim())
}

/** Ids, then classes, attributes and pseudo-classes: `:where` weighs nothing and `:not` its heaviest argument. */
function specificity(selector: string): number {
  let weight = 0
  let index = 0
  while (index < selector.length) {
    const char = selector[index]!
    const rest = selector.slice(index)
    const functional = /^:(where|not|is)\(/.exec(rest)
    if (functional) {
      const open = index + functional[0].length - 1
      const close = balancedArguments(selector, open)
      if (functional[1] !== "where")
        weight += Math.max(...splitList(selector.slice(open + 1, close)).map((part) => specificity(part)))
      index = close + 1
    } else if (char === "#") {
      weight += 100
      index++
    } else if (char === "[") {
      weight += 1
      index = selector.indexOf("]", index) + 1
    } else if (char === DOT || (char === ":" && selector[index + 1] !== ":")) {
      weight += 1
      index++
    } else index++
  }
  return weight
}

function matches(element: Element, selector: string) {
  try {
    return element.matches(selector)
  } catch {
    return false
  }
}

function substitute(value: string, own: (name: string) => string | undefined, seen = new Set<string>()): string {
  const at = value.indexOf("var(")
  if (at === -1) return value
  const close = balancedArguments(value, at + 3)
  const [name = "", ...fallback] = splitList(value.slice(at + 4, close))
  const found = seen.has(name) ? undefined : own(name)
  const used = found === undefined ? fallback.join(", ") : substitute(found, own, new Set([...seen, name]))
  return substitute(`${value.slice(0, at)}${used}${value.slice(close + 1)}`, own, seen)
}

/** What `name` computes to on `element`: the winning declaration, else the parent's. */
function computed(sheet: Sheet, element: Element, name: string): string | undefined {
  const winner = sheet.rules
    .flatMap((rule) =>
      splitList(rule.selector)
        .filter((selector) => matches(element, selector))
        .flatMap((selector) =>
          rule.declarations
            .filter((declaration) => declaration.name === name)
            .map((declaration) => ({ declaration, weight: specificity(selector), order: rule.order })),
        ),
    )
    .toSorted(
      (a, b) =>
        Number(a.declaration.important) - Number(b.declaration.important) || a.weight - b.weight || a.order - b.order,
    )
    .at(-1)
  if (winner?.declaration.value === "initial") return undefined
  if (winner) return substitute(winner.declaration.value, (other) => computed(sheet, element, other))
  if (!element.parentElement) return undefined
  return computed(sheet, element.parentElement, name)
}

function page(files: readonly string[], html: string, darkSystem = false) {
  const sheet: Sheet = { rules: [] }
  for (const file of files) parse(read(file), sheet, darkSystem)
  const document = new DOMParser().parseFromString(html, "text/html")
  return {
    shadow: (selector: string) => computed(sheet, document.querySelector(selector)!, "--floating-shadow"),
    themeShadow: (selector: string) => computed(sheet, document.querySelector(selector)!, "--theme-floating-shadow"),
  }
}

const orders = [
  ["theme.css", "theme-glass.css", "theme-liquid.css"],
  ["theme-glass.css", "theme-liquid.css", "theme.css"],
] as const

const darkShadow = page(["theme.css"], '<html class="dark"><body></body></html>').shadow("html")

describe("a theme's floating shadow doesn't depend on the order of the theme files", () => {
  test.each(orders)("with %s first", (...files) => {
    for (const theme of ["glass", "liquid"]) {
      const dark = page(
        files,
        `<html class="dark" data-theme="${theme}"><body><div class="dark"><p></p></div><nav data-palette="ocean"></nav></body></html>`,
      )
      expect(dark.shadow("html"), theme).toBe(dark.themeShadow("html"))
      expect(dark.shadow("html"), theme).not.toBe(darkShadow)
      expect(dark.shadow("body"), theme).toBe(dark.themeShadow("html"))
      expect(dark.shadow("nav"), `a palette inside dark ${theme}`).toBe(dark.themeShadow("html"))
      expect(dark.shadow("div"), `a dark region inside ${theme}`).toBe(darkShadow)
      expect(dark.shadow("p"), `inside a dark region inside ${theme}`).toBe(darkShadow)
      const region = page(
        files,
        `<html><body><main data-theme="${theme}"><div class="dark"></div></main></body></html>`,
      )
      expect(region.shadow("main"), `a ${theme} region`).toBe(region.themeShadow("main"))
      expect(region.shadow("div"), `a dark region inside a ${theme} region`).toBe(darkShadow)
      const system = page(files, `<html data-theme="${theme}"><body></body></html>`, true)
      expect(system.shadow("html"), `${theme} in a dark system scheme`).toBe(system.themeShadow("html"))
      const flat = page(files, `<html class="dark" data-theme="${theme}" data-elevation="flat"><body></body></html>`)
      expect(flat.shadow("html"), `${theme} flat`).toBe("0 0 #0000")
    }
  })

  test("liquid material keeps its shadow, and a dark region inside it the dark one", () => {
    for (const files of orders) {
      const nav = page(
        files,
        '<html class="dark"><body><nav data-material="liquid"><div class="dark"></div></nav></body></html>',
      )
      expect(nav.shadow("nav")).toBe(nav.themeShadow("nav"))
      expect(nav.shadow("nav")).not.toBe(darkShadow)
      expect(nav.shadow("div")).toBe(darkShadow)
    }
  })

  test("no theme item registers a property, which shadcn adds again on every add", () => {
    const registry = JSON.parse(readFileSync("registry.json", "utf8")) as {
      items: { name: string; css?: Record<string, unknown> }[]
    }
    const themes = registry.items.filter((item) => item.name.startsWith("theme"))
    expect(themes.map((item) => item.name)).toEqual(expect.arrayContaining(["theme", "theme-glass", "theme-liquid"]))
    for (const item of themes)
      expect(
        Object.keys(item.css ?? {}).filter((key) => key.startsWith("@property")),
        item.name,
      ).toEqual([])
  })

  test("the dark shadow stays the dark one without a theme", () => {
    expect(darkShadow).toMatch(/^inset 0 1px 0 oklch\(1 0 0 \/ 0\.05\)/)
    for (const files of orders)
      expect(page(files, '<html class="dark"><body></body></html>').shadow("body")).toBe(darkShadow)
  })
})
