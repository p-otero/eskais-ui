import { readFileSync } from "node:fs"
import { expect, test } from "vitest"

const COMMA = ","

const themeFiles = ["theme.css", "theme-compact.css", "theme-glass.css", "theme-liquid.css", "palettes.css"]
const sheets = themeFiles.map((file) => ({
  file,
  css: readFileSync(`registry/styles/${file}`, "utf8").replaceAll(/\/\*[\s\S]*?\*\//g, ""),
}))

const flatSelector = [
  '[data-elevation="flat"]',
  '[data-elevation="flat"] [data-theme]',
  '[data-elevation="flat"] [data-material]',
  '[data-elevation="flat"][data-theme]',
].join(",\n")

const depthTokens = [
  "--surface-shadow",
  "--surface-backdrop",
  "--control-shadow",
  "--control-thumb-shadow",
  "--glass-opacity",
  "--glass-rim",
  "--glass-sheen",
  "--floating-shadow",
  "--floating-backdrop",
  "--floating-opacity",
  "--control-glass-opacity",
  "--control-glass-rim",
  "--control-glass-sheen",
]

function selectorList(selector: string) {
  const parts = [""]
  let depth = 0
  for (const char of selector) {
    if (char === "(") depth++
    if (char === ")") depth--
    if (char === COMMA && depth === 0) parts.push("")
    else parts[parts.length - 1] += char
  }
  return parts.map((part) => part.trim())
}

function rules(css: string) {
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector = "", body = ""]) => ({
    selector: selector.trim(),
    declarations: [...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, name = "", value = ""]) => ({ name, value })),
  }))
}

function specificity(selector: string) {
  const unscored = selector.replaceAll(/:where\([^)]*\)+/g, "").replaceAll(":not(", "(")
  return (unscored.match(/\[|\.|:/g) ?? []).length
}

const theme = sheets.find(({ file }) => file === "theme.css")!.css
const flat = Object.fromEntries(
  rules(theme)
    .find(({ selector }) => selector === flatSelector)!
    .declarations.map(({ name, value }) => [name, value]),
)

test("flat elevation drops the shadow, backdrop, sheen, rim and translucency of surfaces, controls and floating UI", () => {
  expect(flat).toEqual({
    "--surface-shadow": "0 0 #0000",
    "--surface-backdrop": "none",
    "--control-shadow": "0 0 #0000",
    "--control-thumb-shadow": "0 0 #0000",
    "--glass-opacity": "100% !important",
    "--glass-rim": "0 0 #0000",
    "--glass-sheen": "none",
    "--floating-shadow": "0 0 #0000",
    "--floating-backdrop": "none",
    "--floating-opacity": "100%",
    "--control-glass-opacity": "100%",
    "--control-glass-rim": "0 0 #0000",
    "--control-glass-sheen": "none",
  })
})

test("every theme adds depth on a selector the flat rule outranks, so flat reaches it in any scope", () => {
  const declared = sheets.flatMap(({ file, css }) =>
    rules(css)
      .filter(({ selector }) => selector !== flatSelector)
      .flatMap(({ selector, declarations }) =>
        declarations
          .filter(({ name, value }) => depthTokens.includes(name) && !value.includes("!important"))
          .flatMap(({ name }) =>
            selectorList(selector).map((part) => ({
              file,
              name,
              selector: part,
            })),
          ),
      ),
  )
  expect(declared.length).toBeGreaterThan(0)
  for (const { file, name, selector } of declared) {
    expect(flat, `${file} ${selector} ${name}`).toHaveProperty(name)
    expect(specificity(selector), `${file} ${selector}`).toBeLessThanOrEqual(1)
  }
})

const root = Object.fromEntries(
  rules(theme)
    .find(({ selector }) => selector === ":where(:root)")!
    .declarations.map(({ name, value }) => [name, value]),
)

test("control shadows default to the Tailwind presets they replace, so nothing changes outside flat", () => {
  expect(root["--control-shadow"]).toBe("0 1px 2px 0 rgb(0 0 0 / 0.05)")
  expect(root["--control-thumb-shadow"]).toBe("0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1)")
  expect(theme).toContain("--shadow-control: var(--control-shadow);")
  expect(theme).toContain("--shadow-control-thumb: var(--control-thumb-shadow);")
})

test("no control keeps a fixed Tailwind shadow preset that flat elevation can't reach", () => {
  const controls = [
    "checkbox",
    "color-picker",
    "field",
    "file-input",
    "radio-group",
    "segmented-control",
    "slider",
    "switch",
    "tree",
  ]
  for (const name of controls) {
    expect(readFileSync(`registry/ui/${name}.tsx`, "utf8"), name).not.toMatch(/\bshadow-(?:xs|sm)\b/)
  }
})
