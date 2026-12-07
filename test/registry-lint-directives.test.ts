import { readFileSync } from "node:fs"
import { basename, matchesGlob, resolve } from "node:path"
import { pathToFileURL } from "node:url"

import { expect, test } from "vitest"

import registry from "../registry.json"

type RuleSetting = string | [string, ...unknown[]]
type LintConfig = {
  extends?: string[]
  plugins?: string[]
  jsPlugins?: string[]
  rules?: Record<string, RuleSetting>
  overrides?: { files: string[]; rules: Record<string, RuleSetting> }[]
}
type Directive = { file: string; installedAt: string; line: number; rule: string }

const presetPath = "registry/rules/eskais-ui.oxlintrc.json"
const installedDirectory: Record<string, string> = {
  "registry:ui": "src/components/ui",
  "registry:lib": "src/lib",
  "registry:hook": "src/hooks",
  "registry:component": "src/components",
}
const oxlintDefaultPlugins = ["unicorn", "typescript", "oxc"]

const shippedFiles = (registry.items as { files?: { path: string; type: string }[] }[])
  .flatMap((item) => item.files ?? [])
  .filter((file) => file.type in installedDirectory)
  .map((file) => ({ path: file.path, installedAt: `${installedDirectory[file.type]}/${basename(file.path)}` }))

const directivePattern = /oxlint-disable(?:-next-line|-line)?\s+(.+?)(?:\s+--|\s*\*\/|$)/

function directivesIn(file: { path: string; installedAt: string }): Directive[] {
  return readFileSync(file.path, "utf8")
    .split("\n")
    .flatMap((text, index) => {
      const rules = directivePattern.exec(text)?.[1]
      if (!rules) return []
      return rules.split(",").map((rule) => ({ ...file, file: file.path, line: index + 1, rule: rule.trim() }))
    })
}

const directives = shippedFiles.flatMap(directivesIn)

function readConfig(path: string): LintConfig {
  return JSON.parse(readFileSync(path, "utf8")) as LintConfig
}

const preset = readConfig(presetPath)
const extended = (preset.extends ?? []).map((path) => readConfig(path))

function severity(setting: RuleSetting | undefined) {
  return Array.isArray(setting) ? setting[0] : setting
}

function settingAt(rule: string, installedAt: string) {
  let setting: RuleSetting | undefined
  for (const config of [...extended, preset]) setting = config.rules?.[rule] ?? setting
  for (const override of preset.overrides ?? []) {
    if (override.files.some((glob) => matchesGlob(installedAt, glob))) setting = override.rules[rule] ?? setting
  }
  return severity(setting)
}

async function jsPluginRules() {
  const sources: Record<string, string> = {
    eskais: pathToFileURL(resolve("registry/rules/eskais-oxlint-plugin.js")).href,
    "p-otero": pathToFileURL(resolve("node_modules/@p-otero/oxlint-rules/dist/plugin.js")).href,
    shadcn: "@shadcn/lint",
  }
  const rules = new Map<string, Set<string>>()
  for (const [prefix, source] of Object.entries(sources)) {
    const plugin = (await import(source)) as { default: { rules: Record<string, unknown> } }
    rules.set(prefix, new Set(Object.keys(plugin.default.rules)))
  }
  return rules
}

test("every rule a shipped file suppresses comes from a plugin the consumer preset loads, and is on where the file lands", async () => {
  expect(directives.length).toBeGreaterThan(0)
  const plugins = new Set([
    ...oxlintDefaultPlugins,
    ...extended.flatMap((c) => c.plugins ?? []),
    ...(preset.plugins ?? []),
  ])
  const jsRules = await jsPluginRules()
  const missing = directives.flatMap(({ file, line, rule, installedAt }) => {
    const prefix = rule.includes("/") ? rule.slice(0, rule.indexOf("/")) : undefined
    const where = `${file}:${String(line)} ${rule}`
    if (prefix === undefined) return []
    const fromJsPlugin = jsRules.get(prefix)
    if (!fromJsPlugin) return plugins.has(prefix) ? [] : [`${where}: the preset doesn't load the ${prefix} plugin`]
    if (!fromJsPlugin.has(rule.slice(prefix.length + 1))) return [`${where}: the ${prefix} plugin has no such rule`]
    const on = settingAt(rule, installedAt)
    return on === undefined || on === "off" ? [`${where}: off in ${presetPath} at ${installedAt}`] : []
  })
  expect(missing).toEqual([])
})

test("the shipped strict preset runs the type-aware rules registry code passes, with the same exceptions", () => {
  const repo = readConfig("tooling/oxlint-type-aware.json")
  const shipped = readConfig("registry/rules/eskais-ui-strict.oxlintrc.json")
  expect(shipped.rules).toEqual(repo.rules)
  const forShippedFiles = (repo.overrides ?? []).filter((override) => !override.files[0]?.includes("registry/rules/"))
  expect(shipped.overrides?.map((override) => override.rules)).toEqual(
    forShippedFiles.map((override) => override.rules),
  )
})
