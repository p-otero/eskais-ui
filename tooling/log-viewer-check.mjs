import { mkdir } from "node:fs/promises"
import { resolve } from "node:path"

import { withShowcaseE2E } from "./showcase-browser.mjs"

const shotsArg = process.argv.find((arg) => arg.startsWith("--screenshots="))
const shots = shotsArg ? resolve(shotsArg.slice(14)) : undefined
const palettes = ["default", "blue", "violet", "green", "orange"]

const ESC = "\u001b"
const sgr = (codes, text) => `${ESC}[${codes}m${text}${ESC}[0m`
const named = Array.from({ length: 8 }, (_, index) => index)
const lines = [
  ...named.map((index) => ({
    text: `${sgr(String(30 + index), `fg ${String(index)}`)} ${sgr(String(90 + index), `bright ${String(index)}`)}`,
  })),
  ...named.map((index) => ({
    text: `${sgr(`7;${String(30 + index)}`, ` inverse ${String(index)} `)} ${sgr(String(40 + index), ` bg ${String(index)} `)}`,
  })),
  ...Array.from({ length: 16 }, (_row, row) => ({
    text: Array.from({ length: 16 }, (_column, column) => sgr(`38;5;${String(row * 16 + column)}`, "▇a")).join(""),
  })),
  {
    text: `${sgr("38;2;255;255;255", "white")} ${sgr("38;2;0;0;0", "black")} ${sgr("38;2;255;255;0", "yellow")} ${sgr("1;2;38;2;0;0;255", "dim blue")}`,
  },
  ...named.map((index) => ({ text: `${sgr(String(30 + index), `error fg ${String(index)}`)}`, level: "error" })),
]

async function measure(page, selector, minimum) {
  return page.evaluate(
    ([query, least]) => {
      const canvas = new OffscreenCanvas(1, 1).getContext("2d")
      const rgba = (css) => {
        canvas.clearRect(0, 0, 1, 1)
        canvas.fillStyle = "#000"
        canvas.fillStyle = css
        canvas.fillRect(0, 0, 1, 1)
        return [...canvas.getImageData(0, 0, 1, 1).data]
      }
      // oxlint-disable-next-line unicorn/consistent-function-scoping -- runs in the page, which can't see this module
      const channel = (value) => {
        const c = value / 255
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
      }
      const luminance = ([r, g, b]) => {
        return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
      }
      const backdrop = (element) => {
        const layers = []
        for (let node = element; node; node = node.parentElement) {
          const fill = rgba(getComputedStyle(node).backgroundColor)
          if (fill[3] > 0) layers.push(fill)
          if (fill[3] === 255) break
        }
        return layers.reduceRight(
          (under, [r, g, b, a]) => [r, g, b].map((value, index) => (value * a + under[index] * (255 - a)) / 255),
          [255, 255, 255],
        )
      }
      const failures = []
      let checked = 0
      let lowest = Number.POSITIVE_INFINITY
      for (const span of document.querySelectorAll(query)) {
        if (span.textContent?.trim() === "") continue
        const dot = getComputedStyle(span, "::before").content !== "none" && span.dataset.slot === "log-viewer-source"
        const text = rgba(dot ? getComputedStyle(span, "::before").backgroundColor : getComputedStyle(span).color)
        const back = backdrop(span)
        const [light, dark] = [luminance(text), luminance(back)].toSorted((a, b) => b - a)
        const ratio = (light + 0.05) / (dark + 0.05)
        checked++
        lowest = Math.min(lowest, ratio)
        if (ratio < least)
          failures.push(`${span.textContent?.trim()} (${span.getAttribute("style")}): ${ratio.toFixed(2)}`)
      }
      return { checked, failures, lowest }
    },
    [selector, minimum],
  )
}

const levelLines = [
  { text: "WARN slow request /api/tasks took 1200ms", source: "backend", level: "warn" },
  { text: "ERROR /api/tasks failed: connect ECONNREFUSED", source: "backend", level: "error" },
  { text: "[warn] React: each child in a list should have a unique key", source: "frontend" },
  { text: "LOG:  duration: 1.4 ms  statement: SELECT 1", source: "db", level: "debug" },
  { text: "INFO GET /api/session 200 5ms", source: "backend", level: "info" },
  { text: "ERROR:  duplicate key value violates unique constraint", source: "db", level: "error" },
]

const levelChecks = [
  ["level words", '[data-slot="log-viewer-text"] span[class*="text-"]', 4.5, 30],
  ["line text", '[data-slot="log-viewer-text"]', 4.5, 45],
  ["error line text", '[data-error] [data-slot="log-viewer-text"], [data-error] time', 4.5, 15],
  ["source dots", '[data-slot="log-viewer-source"]', 3, 45],
]

async function setScheme(page, mode, palette) {
  await page.evaluate(
    ([scheme, name]) => {
      const html = document.documentElement
      html.classList.toggle("dark", scheme === "dark")
      html.dataset.colorScheme = scheme
      if (name === "default") delete html.dataset.palette
      else html.dataset.palette = name
      return new Promise((done) => {
        requestAnimationFrame(() => {
          for (const animation of document.getAnimations()) {
            if (animation instanceof CSSTransition) animation.finish()
          }
          requestAnimationFrame(() => done())
        })
      })
    },
    [mode, palette],
  )
}

const failures = []
await withShowcaseE2E(
  async ({ e2e, origin }) => {
    await e2e.assertFlows([
      {
        id: "highlight-full",
        autoReset: false,
        async run({ page }) {
          await page.goto(`${origin}/?demo=log-bench&highlight=full`)
          await page.waitForFunction(() => globalThis.logBench !== undefined)
          await page.evaluate((input) => globalThis.logBench.store.append(input), lines)
          await page.waitForFunction(
            () => document.querySelectorAll('[data-slot="log-viewer-text"] span[style]').length >= 250,
            undefined,
            { timeout: 3000 },
          )
          for (const mode of ["light", "dark"]) {
            for (const palette of palettes) {
              await setScheme(page, mode, palette)
              const result = await measure(page, '[data-slot="log-viewer-text"] span[style]', 4.5)
              console.log(
                `${mode} ${palette}: ${String(result.checked)} coloured runs, lowest ${result.lowest.toFixed(2)}:1, ${String(result.failures.length)} under 4.5:1`,
              )
              if (result.checked < 250)
                failures.push(`${mode} ${palette}: only ${String(result.checked)} coloured runs measured`)
              failures.push(...result.failures.map((failure) => `${mode} ${palette}: ${failure}`))
            }
          }
        },
      },
      {
        id: "levels",
        autoReset: false,
        async run({ page }) {
          await page.goto(`${origin}/?demo=log-bench`)
          await page.waitForFunction(() => globalThis.logBench !== undefined)
          await page.evaluate(
            (input) => globalThis.logBench.store.append(input),
            Array.from({ length: 10 }, () => levelLines).flat(),
          )
          await page.waitForFunction(
            () => document.querySelectorAll('[data-slot="log-viewer-text"]').length >= 45,
            undefined,
            { timeout: 3000 },
          )
          for (const mode of ["light", "dark"]) {
            for (const palette of palettes) {
              await setScheme(page, mode, palette)
              for (const [name, selector, minimum, expected] of levelChecks) {
                const result = await measure(page, selector, minimum)
                console.log(
                  `levels ${mode} ${palette} ${name}: ${String(result.checked)} measured, lowest ${result.lowest.toFixed(2)}:1`,
                )
                if (result.checked < expected)
                  failures.push(`levels ${mode} ${palette} ${name}: only ${String(result.checked)} measured`)
                failures.push(
                  ...result.failures.map(
                    (failure) => `levels ${mode} ${palette} ${name}: ${failure} (< ${String(minimum)})`,
                  ),
                )
              }
            }
          }
        },
      },
      ...(shots
        ? [
            [1100, 720],
            [390, 760],
          ].map(([width, height]) => ({
            id: `shots-${String(width)}`,
            autoReset: false,
            async run({ page }) {
              await mkdir(shots, { recursive: true })
              await page.setViewportSize({ width, height })
              await page.goto(`${origin}/?demo=log-viewer`)
              await page.locator('[data-slot="log-viewer-log"]').waitFor()
              await page.waitForFunction(
                () => document.querySelectorAll('[data-slot="log-viewer-text"]').length >= 5,
                undefined,
                { timeout: 5000 },
              )
              for (const mode of ["light", "dark"]) {
                await setScheme(page, mode, "default")
                await page.getByRole("button", { name: "Pause stream" }).click()
                await page.screenshot({ path: resolve(shots, `log-viewer-${mode}-${String(width)}.png`) })
                await page.getByRole("button", { name: "Resume stream" }).click()
              }
            },
          }))
        : []),
    ])
    if (shots) console.log(`Screenshots in ${shots}`)
  },
  { lanes: 2, route: "/?harness=1&demo=log-bench" },
)

if (failures.length > 0) {
  console.error(failures.join("\n"))
  process.exitCode = 1
}
