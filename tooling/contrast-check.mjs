import { createRequire } from "node:module"

import { setAppearance, withShowcaseE2E } from "./showcase-browser.mjs"

const axePath = createRequire(import.meta.url).resolve("axe-core/axe.min.js")
const cdpSessions = new WeakMap()

async function cdpFor(page) {
  let session = cdpSessions.get(page)
  if (!session) {
    session = await page.context().newCDPSession(page)
    cdpSessions.set(page, session)
  }
  return session
}

async function flushFrames(page) {
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
}
const palettesFlag = process.argv.find((arg) => arg.startsWith("--palettes="))
const [themesArg, glassOpacity] = process.argv.slice(2).filter((arg) => arg !== palettesFlag)
const themes = (themesArg ?? "default,compact").split(",")
const palettes = palettesFlag ? palettesFlag.slice("--palettes=".length).split(",") : [undefined]
const failures = []

// Workaround: Playwright's page.evaluate has no timeout of its own; a stalled render would hang the job until CI kills it.
async function within(label, promise, ms = 60_000) {
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Timed out after ${ms} ms: ${label}`)), ms)
  })
  try {
    return await Promise.race([promise, timeout])
  } finally {
    clearTimeout(timer)
  }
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

async function measure(page, selector) {
  const text = await page.evaluate(async (target) => {
    const element = document.querySelector(target)
    if (!element || !element.textContent?.trim()) return null
    // Workaround: xterm.js redraws its rows, replacing these spans, when the terminal scrolls into view, so the hidden
    // text comes back before the screenshot. Its minimumContrastRatio (4.5 in Terminal) adjusts every colour instead.
    if (element.closest(".xterm-rows")) return null
    element.scrollIntoView({ block: "center" })
    // Spec: `content-visibility: auto` content lays out only once it nears the viewport, a frame after the scroll, and can
    // move everything below it, so boxes read before then point the screenshot at the wrong pixels.
    for (let frame = 0; frame < 3; frame++) await new Promise(requestAnimationFrame)
    const range = document.createRange()
    range.selectNodeContents(element)
    const own = element.getBoundingClientRect()
    const boxes = [...range.getClientRects()]
      .map((line) => {
        const left = Math.max(line.left, own.left)
        const top = Math.max(line.top, own.top)
        const width = Math.min(line.right, own.right) - left
        const height = Math.min(line.bottom, own.bottom) - top
        return { x: left, y: top, width, height }
      })
      .filter((line) => line.width >= 1 && line.height >= 1)
    const style = getComputedStyle(element)
    // Spec: SVG text is painted with fill, which text-fill-color neither sets nor hides.
    const paint = element instanceof SVGElement ? "fill" : "-webkit-text-fill-color"
    const canvas = new OffscreenCanvas(1, 1).getContext("2d")
    canvas.fillStyle = element instanceof SVGElement ? style.fill : style.color
    canvas.fillRect(0, 0, 1, 1)
    const color = [...canvas.getImageData(0, 0, 1, 1).data]
    if (color[3] === 0) return null
    element.style.setProperty(paint, "transparent")
    for (let node = element; node; node = node.parentElement) node.dataset.contrastMeasure = ""
    const line = Number.parseFloat(style.lineHeight) || Number.parseFloat(style.fontSize) * 1.5
    for (const mark of element.querySelectorAll("*")) {
      const rect = mark.getBoundingClientRect()
      const replaced = mark.matches("svg, img, input, canvas, [aria-hidden='true']")
      if ((replaced || !mark.textContent?.trim()) && rect.width <= line * 1.5 && rect.height <= line * 1.5) {
        mark.dataset.contrastMark = ""
      }
    }
    const size = Number.parseFloat(style.fontSize)
    const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700)
    return { boxes, color, large, scrollX: window.scrollX, scrollY: window.scrollY }
  }, selector)
  if (!text || text.boxes.length === 0) return null
  const pngs = []
  const cdp = await cdpFor(page)
  for (const box of text.boxes) {
    const { data } = await cdp.send("Page.captureScreenshot", {
      format: "png",
      clip: {
        x: box.x + text.scrollX,
        y: box.y + text.scrollY,
        width: box.width,
        height: box.height,
        scale: 1,
      },
    })
    pngs.push(data)
  }
  await page.evaluate((target) => {
    const element = document.querySelector(target)
    element?.style.removeProperty("-webkit-text-fill-color")
    element?.style.removeProperty("fill")
    for (const node of document.querySelectorAll("[data-contrast-measure]")) delete node.dataset.contrastMeasure
    if (!element) return
    for (const mark of element.querySelectorAll("[data-contrast-mark]")) delete mark.dataset.contrastMark
  }, selector)
  const contrast = await page.evaluate(
    async ({ encodedList, color: [r, g, b, alpha] }) => {
      // oxlint-disable-next-line unicorn/consistent-function-scoping -- runs in the page, which can't see module scope
      const ch = (value) => {
        const c = value / 255
        return c <= 0.040_45 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
      }
      const lum = ([red, green, blue]) => 0.2126 * ch(red) + 0.7152 * ch(green) + 0.0722 * ch(blue)
      const contrastRatio = (a, bColor) => {
        const la = lum(a)
        const lb = lum(bColor)
        return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
      }
      const ratios = []
      for (const encoded of encodedList) {
        const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${encoded}`)).blob())
        const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")
        context.drawImage(bitmap, 0, 0)
        const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height)
        for (let index = 0; index < data.length; index += 4) {
          const bg = [data[index], data[index + 1], data[index + 2]]
          const fg = [
            (r * alpha + bg[0] * (255 - alpha)) / 255,
            (g * alpha + bg[1] * (255 - alpha)) / 255,
            (b * alpha + bg[2] * (255 - alpha)) / 255,
          ]
          ratios.push(contrastRatio(fg, bg))
        }
      }
      ratios.sort((x, y) => x - y)
      return ratios[Math.floor(ratios.length * 0.02)]
    },
    { encodedList: pngs, color: text.color },
  )
  return { contrast, required: text.large ? 3 : 4.5 }
}

const wcag = ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]
const wholeRun = [{ name: "axe", options: { runOnly: wcag } }]
// Perf: one axe run over the whole showcase (13,000 elements) took 37 s at a quarter of the CPU and went past the 60 s
// limit on a loaded machine. The page runs below check the same rules over the same elements, a share at a time:
// color-contrast alone takes as long as every other rule together, and its time follows the elements it checks.
const slowRules = ["scrollable-region-focusable", "link-in-text-block", "target-size", "select-name"]

async function pageRuns(page) {
  const half = await page.evaluate(() => {
    const sections = [...(document.querySelector("main")?.children ?? [])]
    const sizes = sections.map((section) => section.querySelectorAll("*").length + 1)
    const total = sizes.reduce((sum, size) => sum + size, 0)
    let count = 0
    for (let reached = 0; count < sizes.length && reached < total / 2; count++) reached += sizes[count] ?? 0
    return `main > :nth-child(-n + ${String(count)})`
  })
  const colorContrast = { runOnly: { type: "rule", values: ["color-contrast"] } }
  return [
    { name: "axe color-contrast, first half of main", context: { include: [[half]] }, options: colorContrast },
    {
      name: "axe color-contrast, rest of the page",
      context: { include: [["body"]], exclude: [[half]] },
      options: colorContrast,
    },
    { name: "axe slow rules", options: { runOnly: { type: "rule", values: slowRules } } },
    {
      name: "axe other rules",
      options: {
        runOnly: wcag,
        rules: Object.fromEntries(["color-contrast", ...slowRules].map((rule) => [rule, { enabled: false }])),
      },
    },
  ]
}

async function axeRuns(page, scope, context, runs) {
  const results = []
  for (const run of runs) {
    const started = performance.now()
    results.push(
      await within(
        `${scope} ${run.name}`,
        page.evaluate(({ include, options }) => window.axe.run(include, options), {
          include: run.context ?? context,
          options: run.options,
        }),
      ),
    )
    console.log(`${scope} ${run.name}: ${String(Math.round(performance.now() - started))} ms`)
  }
  return {
    ran: new Set(
      results.flatMap((result) =>
        [result.passes, result.violations, result.incomplete, result.inapplicable].flat().map((rule) => rule.id),
      ),
    ),
    violations: results.flatMap((result) => result.violations),
    incomplete: results.flatMap((result) => result.incomplete),
  }
}

async function check(page, scope, context, runs = wholeRun) {
  const result = await axeRuns(page, scope, context, runs)
  for (const violation of result.violations) {
    for (const node of violation.nodes)
      failures.push(`${scope} ${violation.id} ${node.target.join(" ")}: ${node.failureSummary}`)
  }
  const unresolved = result.incomplete.filter((rule) => rule.id === "color-contrast").flatMap((rule) => rule.nodes)
  let measured = 0
  for (const node of unresolved) {
    const selector = node.target.join(" ")
    const found = await within(`${scope} measure ${selector}`, measure(page, selector))
    if (!found) continue
    measured++
    if (found.contrast < found.required) {
      failures.push(`${scope} measured contrast ${found.contrast.toFixed(2)} < ${found.required} at ${selector}`)
    }
  }
  console.log(`${scope}: ${result.violations.length} axe violations, ${measured} measured in pixels`)
  return result.ran
}

const tokenPairs = [
  ["primary-foreground", "primary", 4.5],
  ["primary", "background", 4.5],
  ["primary", "card", 3],
  ...["background", "card", "muted", "diff-added", "diff-removed"].map((surface) => ["ring", surface, 3]),
  ["foreground", "background", 4.5],
  ["muted-foreground", "muted", 4.5],
  ["muted-foreground", "background", 4.5],
  ["accent-foreground", "accent", 4.5],
  ["secondary-foreground", "secondary", 4.5],
  ["input-strong", "background", 3],
  ["link", "background", 4.5],
  ["link", "card", 4.5],
  ["link", "muted", 4.5],
  ["link-soft", "background", 4.5],
  ["link-soft", "card", 4.5],
  ["link-soft", "muted", 4.5],
  ...["positive", "negative", "target", "remaining"].flatMap((series) => [
    [`series-${series}`, "background", 3],
    [`series-${series}`, "card", 3],
  ]),
  ...["neutral", "info", "success", "warning", "destructive", "violet"].flatMap((tone) => [
    [`${tone}-soft-foreground`, `${tone}-soft`, 4.5],
    [`${tone}-soft`, "card", 1.1],
    [`${tone}-border`, "background", 1.4],
    [`${tone}-border`, "card", 1.4],
  ]),
  ...["info", "success", "warning", "destructive"].map((tone) => [tone, "popover", 3]),
  ["violet-foreground", "violet", 4.5],
  ["violet", "background", 4.5],
  ["violet", "card", 4.5],
  ["skeleton", "background", 1.15],
  ["skeleton", "card", 1.15],
  ...["muted", "background", "card"].map((surface) => ["nav-current", surface, 1.08]),
  ...["muted", "background", "card", "popover"].flatMap((surface) => [
    ["item-highlight", surface, 1.12],
    ["item-highlight-border", surface, 1.25],
  ]),
  ...["keyword", "string", "number", "comment", "function", "type", "property", "tag", "punctuation"].flatMap(
    (tone) => [
      [`syntax-${tone}`, "muted", 4.5],
      [`syntax-${tone}`, "code-highlight", 4.5],
    ],
  ),
  ["foreground", "code-highlight", 4.5],
  ["muted-foreground", "code-highlight", 4.5],
  ["success-soft-foreground", "success-soft", 4.5],
  ["destructive-soft-foreground", "destructive-soft", 4.5],
  ...["added", "removed"].flatMap((side) => [
    ...["keyword", "string", "number", "comment", "function", "type", "property", "tag", "punctuation"].flatMap(
      (tone) => [
        [`syntax-${tone}`, `diff-${side}`, 4.5],
        [`syntax-${tone}`, `diff-${side}-strong`, 4.5],
      ],
    ),
    ["foreground", `diff-${side}`, 4.5],
    ["foreground", `diff-${side}-strong`, 4.5],
    ["muted-foreground", `diff-${side}-gutter`, 4.5],
    [`diff-${side}-foreground`, `diff-${side}-gutter`, 4.5],
    [`diff-${side}-foreground`, `diff-${side}`, 4.5],
    [`diff-${side}-foreground`, "background", 4.5],
    [`diff-${side}-foreground`, "card", 4.5],
  ]),
]

const layeredPairs = [
  ...["muted", "background", "card"].map((surface) => ["foreground", "nav-current", surface, 4.5]),
  ...["muted", "background", "card", "popover"].map((surface) => ["foreground", "item-highlight", surface, 4.5]),
  ["muted-foreground", "item-highlight", "popover", 4.5],
]

function over([r, g, b, alpha], back) {
  return [r, g, b].map((value, index) => (value * alpha + back[index] * (255 - alpha)) / 255)
}

async function checkTokens(page, scope) {
  const colors = await page.evaluate(
    (names) => {
      const probe = document.createElement("span")
      document.body.append(probe)
      const context = new OffscreenCanvas(1, 1).getContext("2d")
      const rgb = Object.fromEntries(
        names.map((name) => {
          probe.style.color = `var(--${name})`
          context.clearRect(0, 0, 1, 1)
          context.fillStyle = getComputedStyle(probe).color
          context.fillRect(0, 0, 1, 1)
          return [name, [...context.getImageData(0, 0, 1, 1).data]]
        }),
      )
      probe.remove()
      return rgb
    },
    [
      ...new Set([
        ...tokenPairs.flatMap(([a, b]) => [a, b]),
        ...layeredPairs.flat().filter((name) => typeof name === "string"),
      ]),
    ],
  )
  for (const [foreground, background, required] of tokenPairs) {
    const value = ratio(over(colors[foreground], colors[background]), colors[background])
    if (value < required)
      failures.push(`${scope} --${foreground} on --${background}: ${value.toFixed(2)} < ${required}`)
  }
  for (const [text, fill, surface, required] of layeredPairs) {
    const back = over(colors[fill], colors[surface])
    const value = ratio(over(colors[text], back), back)
    if (value < required)
      failures.push(`${scope} --${text} on --${fill} over --${surface}: ${value.toFixed(2)} < ${required}`)
  }
}

const popups = [
  { name: "dialog", open: (page) => page.getByRole("button", { name: "Rename project" }), selector: '[role="dialog"]' },
  {
    name: "listbox",
    open: (page) => page.getByRole("combobox", { name: "Model", exact: true }).first(),
    selector: '[role="listbox"]',
  },
  {
    name: "menu",
    open: (page) => page.getByRole("button", { name: "Actions for Index the docs" }),
    selector: '[role="menu"]',
  },
  {
    name: "command palette",
    open: (page) => page.getByRole("button", { name: "Search commands" }),
    selector: '[data-slot="dialog-content"]:has([data-slot="command"])',
  },
  {
    name: "menubar menu",
    open: (page) => page.getByRole("menuitem", { name: "File", exact: true }),
    selector: '[role="menu"]',
  },
  {
    name: "task detail dialog",
    open: (page) =>
      page
        .getByRole("region", { name: "AgentTaskBoard" })
        .getByRole("button", { name: "Open T-014 Index the docs for search" }),
    selector: '[data-task-detail="dialog"]',
  },
  {
    name: "lightbox",
    open: (page) => page.getByRole("button", { name: "View import-error.png" }),
    selector: '[data-slot="lightbox"]',
  },
  {
    name: "inbox inspector",
    open: (page) => page.getByRole("list", { name: "Messages" }).getByRole("button").first(),
    selector: '[data-slot="side-panel"]',
  },
  {
    name: "shortcuts dialog",
    press: "?",
    selector: '[role="dialog"]:has([data-slot="shortcuts-dialog-row"])',
  },
]

const combinations = palettes.flatMap((palette) =>
  themes.flatMap((theme) => ["light", "dark"].map((mode) => ({ palette, theme, mode }))),
)

await withShowcaseE2E(
  async ({ e2e }) => {
    await e2e.assertFlows(
      combinations.map(({ palette, theme, mode }) => ({
        id: palette ? `${palette}:${theme}:${mode}` : `${theme}:${mode}`,
        autoReset: false,
        async run({ page }) {
          await setAppearance(page, theme, mode, palette)
          if (theme === "glass" && glassOpacity) {
            await page.evaluate(
              (value) => document.documentElement.style.setProperty("--glass-opacity", `${value}%`),
              glassOpacity,
            )
          }
          const scope = palette ? `${palette} ${theme}/${mode}` : `${theme}/${mode}`
          await checkTokens(page, scope)
          const pageRan = await check(page, scope, "body", await pageRuns(page))
          await page.getByRole("button", { name: "Show toast types" }).click()
          await page.locator('[data-slot="toast"][data-type="error"]').waitFor()
          await flushFrames(page)
          const wholeRan = await check(page, `${scope} toasts`, '[data-slot="toast-region"]')
          const skipped = [...wholeRan].filter((rule) => !pageRan.has(rule))
          if (skipped.length > 0) failures.push(`${scope}: the page runs skipped ${skipped.join(", ")}`)
          await page.evaluate(() => {
            for (const close of document.querySelectorAll('[data-slot="toast"] [aria-label="Dismiss"]')) close.click()
          })
          await page.locator('[data-slot="toast"]').first().waitFor({ state: "detached" })
          for (const popup of popups) {
            if (popup.press) await page.keyboard.press(popup.press)
            else await popup.open(page).click()
            await page.locator(popup.selector).first().waitFor()
            await flushFrames(page)
            await check(page, `${scope} ${popup.name}`, popup.selector)
            await page.keyboard.press("Escape")
            await page.locator(popup.selector).first().waitFor({ state: "hidden" })
          }
        },
      })),
    )
  },
  {
    home: true,
    lanes: Math.min(4, combinations.length),
    freezeFlowAnimations: true,
    async setup(page) {
      await page.addScriptTag({ path: axePath })
      await page.addStyleTag({
        content:
          "[data-contrast-measure] { text-decoration-color: transparent !important }\n" +
          "[data-contrast-measure] [data-contrast-mark] { visibility: hidden !important }",
      })
    },
  },
)

if (failures.length > 0) {
  console.error(failures.join("\n"))
  process.exitCode = 1
}
