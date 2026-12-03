import { readFileSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"

import { __unstable__loadDesignSystem } from "tailwindcss"

export const tableFile = "registry/rules/eskais-theme-utilities.js"

const namespaces = [
  "color",
  "spacing",
  "radius",
  "shadow",
  "text",
  "tracking",
  "leading",
  "font",
  "ease",
  "z-index",
  "transition-duration",
  "container",
]

async function designSystem(css: string) {
  const root = process.cwd()
  return __unstable__loadDesignSystem(`@import "tailwindcss";\n${css}`, {
    base: join(root, "registry/styles"),
    async loadStylesheet(id: string, base: string) {
      const file = id === "tailwindcss" ? join(root, "node_modules/tailwindcss/index.css") : resolve(base, id)
      return { path: file, base: dirname(file), content: readFileSync(file, "utf8") }
    },
    async loadModule(id: string) {
      throw new Error(`theme.css loads no module, but asked for ${id}`)
    },
  })
}

function themeTokens(css: string, defaults: string, roots: string[]): string[] {
  const names = new Set<string>()
  const theme = /@theme[^{]*\{([^}]*)\}/g
  for (const [, body] of css.matchAll(theme)) {
    for (const [, variable] of (body ?? "").matchAll(/^\s*--([\w-]+)\s*:/gm)) {
      if (variable === undefined || variable.includes("--") || defaults.includes(`--${variable}:`)) continue
      const namespace = namespaces.find((prefix) => variable.startsWith(`${prefix}-`))
      if (namespace) names.add(variable.slice(namespace.length + 1))
    }
  }
  const longestFirst = roots.toSorted((a, b) => b.length - a.length)
  for (const [, utility] of css.matchAll(/^@utility\s+([\w-]+)\s*\{/gm)) {
    const root = longestFirst.find((prefix) => utility?.startsWith(`${prefix}-`))
    if (root && utility) names.add(utility.slice(root.length + 1))
  }
  return [...names].toSorted()
}

/** Every pairing of a functional Tailwind root with a token theme.css declares, and which of them generate CSS. */
export async function themeUtilitiesSource(): Promise<string> {
  const css = readFileSync("registry/styles/theme.css", "utf8")
  const defaults = readFileSync("node_modules/tailwindcss/theme.css", "utf8")
  const system = await designSystem(css)
  const plain = await designSystem("")
  const roots = system.utilities
    .keys("functional")
    .filter((root) => !root.startsWith("-") && !root.startsWith("@"))
    .toSorted()
  const tailwindWords = (token: string) =>
    plain.candidatesToCss(roots.map((root) => `${root}-${token}`)).some((generated) => generated !== null)
  const tokens = themeTokens(css, defaults, roots).filter((token) => !tailwindWords(token))
  const groups = new Map<string, { roots: string[]; negative: string[]; tokens: string[] }>()
  for (const token of tokens) {
    const candidates = roots.map((root) => `${root}-${token}`)
    const generated = system.candidatesToCss(candidates)
    const allowed = roots.filter((_, index) => generated[index] !== null)
    const negatives = system.candidatesToCss(allowed.map((root) => `-${root}-${token}`))
    const negative = allowed.filter((_, index) => negatives[index] !== null)
    const key = `${allowed.join(" ")}|${negative.join(" ")}`
    const group = groups.get(key) ?? { roots: allowed, negative, tokens: [] }
    group.tokens.push(token)
    groups.set(key, group)
  }
  const data = { roots, groups: [...groups.values()] }
  return `export default ${JSON.stringify(data)}\n`
}

if (import.meta.main) writeFileSync(tableFile, await themeUtilitiesSource())
