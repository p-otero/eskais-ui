/* oxlint-disable no-await-in-loop -- each palette is measured and reset on its tab in turn */
import { withShowcaseE2E } from "./showcase-browser.mjs"

const failures = []
const shots = process.argv.find((arg) => arg.startsWith("--shots="))?.slice("--shots=".length)

function check(label, ok, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${detail ? `: ${detail}` : ""}`)
  if (!ok) failures.push(label)
}

const bounded = [
  "button-default",
  "button-secondary",
  "button-outline",
  "button-ghost",
  "button-destructive",
  "button-icon",
  "toggle-off",
  "toggle-on",
  "toggle-outline",
  "switch-off",
  "switch-on",
  "checkbox-off",
  "checkbox-on",
  "radio-off",
  "radio-on",
  "input",
]
const boundedSlots = [
  "select-trigger",
  "combobox-control",
  "slider-track",
  "slider-thumb",
  "tabs-tab",
  "segmented-control-item",
  "status-pill",
  "badge",
]
const states = [
  ["toggle", "[data-testid=toggle-off]", "[data-testid=toggle-on]"],
  ["switch", "[data-testid=switch-off] [data-slot=switch-thumb]", "[data-testid=switch-on] [data-slot=switch-thumb]"],
  ["switch track", "[data-testid=switch-off]", "[data-testid=switch-on]"],
  ["checkbox", "[data-testid=checkbox-off]", "[data-testid=checkbox-on]"],
  ["tab", "[data-slot=tabs-tab]:not([data-selected])", "[data-slot=tabs-tab][data-selected]"],
  [
    "segmented control",
    "[data-slot=segmented-control-item]:not([data-checked])",
    "[data-slot=segmented-control-item][data-checked]",
  ],
  ["nav-current", "[data-slot=sidebar-item]:not([aria-current])", "[data-slot=sidebar-item][aria-current=page]"],
]
const disabled = [
  ["button", "button-default", "button-disabled"],
  ["outline button", "button-outline", "button-outline-disabled"],
  ["switch", "switch-off", "switch-disabled"],
  ["checkbox", "checkbox-off", "checkbox-disabled"],
  ["input", "input", "input-disabled"],
]
const focusable = ["button-default", "button-ghost", "button-link", "toggle-off", "switch-off", "checkbox-off", "input"]

function installElementReaders() {
  // oxlint-disable-next-line unicorn/consistent-function-scoping -- runs in the page, which can't see module scope
  const visible = (color) => color !== "transparent" && !/rgba\([^)]*,\s*0\)$/.test(color)
  globalThis.edgeOf = (element) => {
    const style = getComputedStyle(element)
    const border = ["Top", "Right", "Bottom", "Left"].some(
      (side) =>
        style[`border${side}Style`] !== "none" &&
        Number.parseFloat(style[`border${side}Width`]) > 0 &&
        visible(style[`border${side}Color`]),
    )
    const outline =
      style.outlineStyle !== "none" && Number.parseFloat(style.outlineWidth) > 0 && visible(style.outlineColor)
    return { border, outline, style: `${style.borderTopWidth} ${style.borderTopColor} / ${style.outline}` }
  }
  globalThis.lookOf = (element) => {
    const style = getComputedStyle(element)
    return [style.backgroundColor, style.color, style.borderTopColor, style.outlineColor].join(" ")
  }
}

async function measureForced(page, scheme) {
  const label = (text) => `forced colours, ${scheme}: ${text}`
  const edges = await page.evaluate(
    ([testIds, slots]) => [
      ...testIds.map((id) => [id, globalThis.edgeOf(document.querySelector(`[data-testid=${id}]`))]),
      ...slots.flatMap((slot) =>
        [...document.querySelectorAll(`[data-slot=${slot}]`)].map((element, index) => [
          `${slot} ${String(index + 1)}`,
          globalThis.edgeOf(element),
        ]),
      ),
    ],
    [bounded, boundedSlots],
  )
  for (const [name, edge] of edges) check(label(`${name} has a visible edge`), edge.border || edge.outline, edge.style)

  const link = await page.evaluate(() => {
    const style = getComputedStyle(document.querySelector("[data-testid=button-link]"))
    return style.textDecorationLine
  })
  check(label("a link button is underlined"), link.includes("underline"), link)

  for (const [name, off, on] of states) {
    const [before, after] = await page.evaluate(
      ([a, b]) => [globalThis.lookOf(document.querySelector(a)), globalThis.lookOf(document.querySelector(b))],
      [off, on],
    )
    check(label(`a selected ${name} looks different`), before !== after, `${before} | ${after}`)
  }
  const radio = await page.evaluate(() => {
    const indicator = document.querySelector("[data-testid=radio-on] [data-slot=radio-indicator]")
    const style = getComputedStyle(indicator)
    return { background: style.backgroundColor, page: getComputedStyle(document.body).backgroundColor }
  })
  check(label("a checked radio shows its dot"), radio.background !== radio.page, `${radio.background} on ${radio.page}`)

  for (const [name, enabled, off] of disabled) {
    const [a, b] = await page.evaluate(
      ([x, y]) => [x, y].map((id) => getComputedStyle(document.querySelector(`[data-testid=${id}]`)).color),
      [enabled, off],
    )
    check(label(`a disabled ${name} is set apart`), a !== b, `${a} | ${b}`)
  }

  const dots = await page.evaluate(() =>
    [...document.querySelectorAll("[data-slot=status-dot]")].map((dot) => {
      const mark = dot.querySelector("[data-slot=status-pill-dot] > :last-child")
      const style = getComputedStyle(mark)
      const box = mark.getBoundingClientRect()
      return {
        tone: dot.dataset.tone,
        shown: box.width >= 4 && box.height >= 4 && style.borderTopStyle !== "none",
        shape: [style.backgroundColor, style.borderTopLeftRadius, style.transform].join(" "),
      }
    }),
  )
  for (const dot of dots) check(label(`the ${dot.tone} status dot shows`), dot.shown, dot.shape)
  const shapes = new Map(dots.map((dot) => [dot.tone, dot.shape]))
  check(
    label("neutral, destructive, warning and success dots differ in shape, not colour"),
    new Set(["neutral", "destructive", "warning", "success"].map((tone) => shapes.get(tone))).size === 4,
  )

  const icon = await page.evaluate(() => {
    const svg = document.querySelector("[data-testid=button-icon] svg")
    const style = getComputedStyle(svg)
    return { stroke: style.stroke, page: getComputedStyle(document.body).backgroundColor }
  })
  check(label("an icon keeps its stroke"), icon.stroke !== "none" && icon.stroke !== icon.page, icon.stroke)

  await page.keyboard.press("Tab")
  for (const id of focusable) {
    await page.locator(`[data-testid=${id}]`).focus()
    const focus = await page.evaluate(() => {
      const element = document.activeElement
      const style = getComputedStyle(element)
      return {
        visible: element.matches(":focus-visible"),
        outline: `${style.outlineStyle} ${style.outlineWidth} ${style.outlineColor}`,
        ok: style.outlineStyle !== "none" && Number.parseFloat(style.outlineWidth) >= 2,
      }
    })
    check(label(`${id} shows its focus`), focus.visible && focus.ok, focus.outline)
  }

  const highlighted = await page.evaluate(() => {
    const item = document.querySelector("[data-slot=list-item]")
    item.setAttribute("data-highlighted", "")
    const style = getComputedStyle(item)
    const outline = `${style.outlineStyle} ${style.outlineWidth}`
    item.removeAttribute("data-highlighted")
    return outline
  })
  check(label("a highlighted item (item-highlight) keeps an outline"), highlighted.startsWith("solid"), highlighted)
}

function channel(value) {
  const c = value / 255
  return c <= 0.040_45 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

function luminance([r, g, b]) {
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

function ratio(a, b) {
  const [light, dark] = [luminance(a), luminance(b)].toSorted((x, y) => y - x)
  return (light + 0.05) / (dark + 0.05)
}

function tokenColorsOverPage(names) {
  const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true })
  const probe = document.createElement("span")
  document.body.append(probe)
  const page = getComputedStyle(document.body).backgroundColor
  const result = Object.fromEntries(
    names.map((name) => {
      probe.style.color = `var(${name})`
      canvas.fillStyle = page
      canvas.fillRect(0, 0, 1, 1)
      canvas.fillStyle = getComputedStyle(probe).color
      canvas.fillRect(0, 0, 1, 1)
      return [name, [...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3)]
    }),
  )
  probe.remove()
  return result
}

const tokenNames = ["--muted-foreground", "--muted", "--background", "--card", "--input", "--input-strong", "--border"]

async function settleColors(page) {
  await page.evaluate(
    () =>
      new Promise((done) => {
        requestAnimationFrame(() => {
          for (const animation of document.getAnimations()) {
            if (animation instanceof CSSTransition) animation.finish()
          }
          requestAnimationFrame(() => done())
        })
      }),
  )
}

async function measureContrast(page, scheme, palette) {
  const label = (text) => `more contrast, ${scheme}, ${palette}: ${text}`
  await page.evaluate((name) => {
    document.documentElement.dataset.palette = name
  }, palette)
  await page.emulateMedia({ forcedColors: "none", contrast: "no-preference", colorScheme: scheme })
  await settleColors(page)
  const base = await page.evaluate(tokenColorsOverPage, tokenNames)
  await page.emulateMedia({ contrast: "more", colorScheme: scheme })
  await settleColors(page)
  const more = await page.evaluate(tokenColorsOverPage, tokenNames)
  for (const surface of ["--muted", "--background", "--card"]) {
    const value = ratio(more["--muted-foreground"], more[surface])
    check(label(`muted text reaches 7:1 on ${surface}`), value >= 7, value.toFixed(2))
  }
  for (const edge of ["--input", "--input-strong"]) {
    for (const surface of ["--muted", "--background", "--card"]) {
      const value = ratio(more[edge], more[surface])
      check(label(`${edge} reaches 4.5:1 on ${surface}`), value >= 4.5, value.toFixed(2))
    }
  }
  const field = await page.evaluate(() => {
    const style = getComputedStyle(document.querySelector("[data-testid=input]"))
    return style.borderTopColor
  })
  check(label("a text field's edge follows --input"), field !== "", field)
  check(
    label("borders are stronger than without it"),
    ratio(more["--border"], more["--background"]) > ratio(base["--border"], base["--background"]),
  )
  await page.emulateMedia({ contrast: "no-preference" })
  await settleColors(page)
  const after = await page.evaluate(tokenColorsOverPage, tokenNames)
  check(label("the default look is unchanged"), JSON.stringify(after) === JSON.stringify(base))
}

// Spec: controls transition their colours, so each mode is emulated before the page loads, not switched under it.
async function openMode(page, origin, scheme) {
  await page.goto(`${origin}/?demo=contrast-modes-check`)
  await page.getByRole("heading", { name: "Contrast modes check" }).waitFor()
  await page.evaluate((dark) => {
    document.documentElement.classList.toggle("dark", dark)
  }, scheme === "dark")
  await page.evaluate(installElementReaders)
  await settleColors(page)
}

await withShowcaseE2E(
  async ({ e2e, origin }) => {
    await e2e.assertFlows([
      ...["light", "dark"].map((scheme) => ({
        id: `forced-${scheme}`,
        autoReset: false,
        async run({ page }) {
          await page.emulateMedia({ forcedColors: "active", colorScheme: scheme, contrast: "no-preference" })
          await openMode(page, origin, scheme)
          await measureForced(page, scheme)
          if (shots) {
            await page.evaluate(() => {
              document.activeElement?.blur()
            })
            await page.screenshot({ path: `${shots}/forced-colors-${scheme}.png`, fullPage: true })
          }
        },
      })),
      ...["light", "dark"].map((scheme) => ({
        id: `contrast-${scheme}`,
        autoReset: false,
        async run({ page }) {
          await page.emulateMedia({ forcedColors: "none", colorScheme: scheme, contrast: "no-preference" })
          await openMode(page, origin, scheme)
          for (const palette of ["neutral", "blue", "violet", "green", "orange"]) {
            await measureContrast(page, scheme, palette)
          }
        },
      })),
    ])
  },
  { lanes: 4, route: "/?harness=1&demo=contrast-modes-check" },
)

if (failures.length > 0) {
  console.error(`\n${String(failures.length)} contrast mode check(s) failed`)
  process.exit(1)
}
console.log("\nContrast modes check passed")
