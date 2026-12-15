import { mkdir } from "node:fs/promises"
import { resolve } from "node:path"

import { withShowcaseE2E } from "./showcase-browser.mjs"

const shotsArg = process.argv.find((arg) => arg.startsWith("--screenshots="))
const shots = shotsArg ? resolve(shotsArg.slice(14)) : undefined

const fail = (message) => {
  throw new Error(`terminal-check: ${message}`)
}

async function open(page, origin, width) {
  await page.setViewportSize({ width, height: 900 })
  await page.goto(`${origin}/?demo=terminal`)
  await page.locator('[data-slot="terminal"][data-status="ready"]').nth(1).waitFor()
  await page.evaluate(() => document.fonts.ready)
  await page.evaluate(
    () =>
      new Promise((done) => {
        requestAnimationFrame(() => requestAnimationFrame(() => done()))
      }),
  )
}

async function waitThemeApplied(page, index = 0) {
  await page
    .waitForFunction(
      (at) => {
        const root = document.querySelectorAll('[data-slot="terminal"]')[at]
        const viewport = root?.querySelector(".xterm-viewport")
        const rows = root?.querySelector(".xterm-rows")
        if (!root || !viewport || !rows) return false
        const canvas = new OffscreenCanvas(1, 1).getContext("2d")
        const rgb = (css) => {
          canvas.clearRect(0, 0, 1, 1)
          canvas.fillStyle = "#000"
          canvas.fillStyle = css
          canvas.fillRect(0, 0, 1, 1)
          return [...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3).join(",")
        }
        return (
          rgb(getComputedStyle(viewport).backgroundColor) === rgb(getComputedStyle(root).backgroundColor) &&
          rgb(getComputedStyle(rows).color) === rgb(getComputedStyle(root).color)
        )
      },
      index,
      { timeout: 2500 },
    )
    .catch(() => {})
}

async function setDark(page, dark) {
  await page.evaluate((value) => {
    document.documentElement.classList.toggle("dark", value)
    document.documentElement.dataset.colorScheme = value ? "dark" : "light"
  }, dark)
  await waitThemeApplied(page, 0)
}

const readPaintedAndThemed = (page, index) =>
  page.evaluate((at) => {
    const canvas = new OffscreenCanvas(1, 1).getContext("2d")
    const rgb = (css) => {
      canvas.clearRect(0, 0, 1, 1)
      canvas.fillStyle = "#000"
      canvas.fillStyle = css
      canvas.fillRect(0, 0, 1, 1)
      return [...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3).join(",")
    }
    const root = document.querySelectorAll('[data-slot="terminal"]')[at]
    const viewport = root.querySelector(".xterm-viewport")
    const screen = root.querySelector('[data-slot="terminal-screen"]')
    const rows = root.querySelector(".xterm-rows")
    return {
      theme: rgb(getComputedStyle(root).backgroundColor),
      painted: rgb(getComputedStyle(viewport).backgroundColor),
      text: rgb(getComputedStyle(rows).color),
      themeText: rgb(getComputedStyle(root).color),
      font: getComputedStyle(rows).fontFamily,
      columns: Math.round(root.querySelector(".xterm-screen").getBoundingClientRect().width),
      screenWidth: Math.round(screen.getBoundingClientRect().width),
      overflow: document.scrollingElement.scrollWidth - innerWidth,
    }
  }, index)

async function check(page, width, mode, index = 0) {
  const state = await readPaintedAndThemed(page, index)
  const where = `${String(width)}px ${mode}`
  if (state.painted !== state.theme)
    fail(`${where}: xterm.js paints ${state.painted}, the theme's card is ${state.theme}`)
  if (state.text !== state.themeText) fail(`${where}: text is ${state.text}, the theme's is ${state.themeText}`)
  if (!state.font.includes("Geist Mono")) fail(`${where}: font is ${state.font}`)
  if (state.columns > state.screenWidth) fail(`${where}: the grid (${String(state.columns)}px) overflows its element`)
  if (state.overflow > 0) fail(`${where}: the page scrolls sideways by ${String(state.overflow)}px`)
  if (shots) {
    await page.locator("main").screenshot({ path: resolve(shots, `terminal-${mode}-${String(width)}.png`) })
  }
}

// Spec: what FitAddon fits to: the element's width less xterm.js's 14px scrollbar, in whole cells.
const readGrid = (page, index) =>
  page.evaluate((at) => {
    const root = document.querySelectorAll('[data-slot="terminal"]')[at]
    const screen = root.querySelector('[data-slot="terminal-screen"]')
    const grid = root.querySelector(".xterm-screen").getBoundingClientRect()
    const rows = root.querySelectorAll(".xterm-rows > div").length
    const style = getComputedStyle(screen)
    const probe = document.createElement("span")
    probe.style.cssText = "position:absolute;visibility:hidden;white-space:pre;font-kerning:none"
    probe.textContent = "W".repeat(32)
    screen.append(probe)
    const cellWidth = probe.getBoundingClientRect().width / 32
    probe.remove()
    return {
      wanted: style.fontSize,
      drawn: getComputedStyle(root.querySelector(".xterm-rows")).fontSize,
      spareWidth: Number.parseInt(style.width) - 14 - grid.width,
      spareHeight: Number.parseInt(style.height) - grid.height,
      cellWidth,
      cellHeight: grid.height / rows,
    }
  }, index)

async function checkGrid(page, index, where) {
  const grid = await readGrid(page, index)
  if (grid.drawn !== grid.wanted) fail(`${where}: xterm.js draws at ${grid.drawn}, the element asks for ${grid.wanted}`)
  if (grid.spareWidth < -0.5 || grid.spareWidth >= grid.cellWidth + 0.5)
    fail(`${where}: the grid leaves ${String(grid.spareWidth)}px of width, not under one cell: ${JSON.stringify(grid)}`)
  if (grid.spareHeight < -0.5 || grid.spareHeight >= grid.cellHeight + 0.5)
    fail(
      `${where}: the grid leaves ${String(grid.spareHeight)}px of height, not under one row: ${JSON.stringify(grid)}`,
    )
}

await withShowcaseE2E(
  async ({ e2e, origin }) => {
    if (shots) await mkdir(shots, { recursive: true })
    await e2e.assertFlows([
      {
        id: "desktop-1100",
        autoReset: false,
        async run({ page }) {
          await open(page, origin, 1100)
          const shell = page.locator('[data-slot="terminal"]').first()
          await shell.click()
          await page.keyboard.type("help")
          await page.keyboard.press("Enter")
          await page.keyboard.type("colours")
          await page.keyboard.press("Enter")
          await page
            .waitForFunction(
              () =>
                document.querySelector('[data-slot="terminal"] .xterm-rows')?.innerText?.includes("Try ls, echo") ??
                false,
              undefined,
              { timeout: 2500 },
            )
            .catch(() => {})
          const text = await shell.locator(".xterm-rows").innerText()
          if (!text.includes("Try ls, echo")) fail(`typing help didn't run it: ${text}`)

          const ringOf = (index) =>
            page.evaluate(
              (at) => getComputedStyle(document.querySelectorAll('[data-slot="terminal"]')[at]).boxShadow,
              index,
            )
          if ((await ringOf(0)).includes("0px 0px 0px 2px"))
            fail("a click shows the focus ring; only keyboard focus should")

          const focusInShell = () =>
            page.evaluate(() => document.querySelector('[data-slot="terminal"]').contains(document.activeElement))
          await page.keyboard.press("Tab")
          if (!(await focusInShell())) fail("Tab left the terminal; it should go to the shell")
          await page.keyboard.press("Escape")
          await page.keyboard.press("Tab")
          if (await focusInShell()) fail("Escape then Tab kept focus in the terminal")
          if (!(await ringOf(1)).includes("0px 0px 0px 2px"))
            fail("keyboard focus on the build log shows no focus ring")
          await shell.click()
          if ((await ringOf(1)).includes("0px 0px 0px 2px"))
            fail("the build log keeps its focus ring after focus left it")

          await shell.click()
          await page.mouse.move(0, 0)
          await setDark(page, false)
          await check(page, 1100, "light")
          await setDark(page, true)
          await check(page, 1100, "dark")
        },
      },
      {
        id: "narrow-390",
        autoReset: false,
        async run({ page }) {
          await open(page, origin, 390)
          const shell = page.locator('[data-slot="terminal"]').first()
          const scrollbar = () =>
            page.evaluate(() => {
              const bar = document.querySelector(
                '[data-slot="terminal"] .xterm-scrollable-element > .scrollbar.vertical',
              )
              const slider = bar?.querySelector(".slider")
              return bar && slider
                ? {
                    track: bar.getBoundingClientRect().width,
                    slider: slider.getBoundingClientRect().width,
                    opacity: getComputedStyle(bar).opacity,
                  }
                : null
            })
          await shell.click()
          await page.keyboard.type("colours")
          await page.keyboard.press("Enter")
          await shell.hover()
          const shown = await scrollbar()
          if (!shown || shown.track > 8 || shown.slider > 4)
            fail(`the scrollbar is wider than ScrollArea's: ${JSON.stringify(shown)}`)
          await page.mouse.move(0, 0)
          await page
            .waitForFunction(
              () => {
                const bar = document.querySelector(
                  '[data-slot="terminal"] .xterm-scrollable-element > .scrollbar.vertical',
                )
                return bar !== null && getComputedStyle(bar).opacity === "0"
              },
              undefined,
              { timeout: 3000 },
            )
            .catch(() => {})
          const idle = await scrollbar()
          if (idle?.opacity !== "0") fail(`the scrollbar stays visible while idle: ${JSON.stringify(idle)}`)
          await shell.click()
          await page.mouse.move(0, 0)
          await setDark(page, false)
          await check(page, 390, "light")
          await setDark(page, true)
          await check(page, 390, "dark")
        },
      },
      {
        id: "compact-offscreen",
        autoReset: false,
        async run({ page }) {
          await open(page, origin, 1100)
          await page.evaluate(
            () =>
              new Promise((done) => {
                document.querySelectorAll('[data-slot="terminal"]')[1].style.marginTop = "200vh"
                requestAnimationFrame(() => requestAnimationFrame(() => done()))
              }),
          )
          const offScreen = await readGrid(page, 1)
          await page.evaluate(() => {
            const html = document.documentElement
            html.dataset.density = "compact"
            html.classList.add("dark")
            html.dataset.colorScheme = "dark"
          })
          await waitThemeApplied(page, 0)
          await page
            .waitForFunction(
              () => {
                const root = document.querySelectorAll('[data-slot="terminal"]')[0]
                const screen = root?.querySelector('[data-slot="terminal-screen"]')
                const rows = root?.querySelector(".xterm-rows")
                return screen && rows && getComputedStyle(rows).fontSize === getComputedStyle(screen).fontSize
              },
              undefined,
              { timeout: 2500 },
            )
            .catch(() => {})
          await checkGrid(page, 0, "after the compact switch")
          await check(page, 1100, "compact dark")
          const waiting = await readGrid(page, 1)
          if (waiting.drawn !== offScreen.drawn)
            fail(`an off-screen terminal redrew at ${waiting.drawn} on the switch; it should wait until it comes near`)
          await check(page, 1100, "compact dark, off-screen", 1)
          await page.locator('[data-slot="terminal"]').nth(1).scrollIntoViewIfNeeded()
          await page
            .waitForFunction(
              () => {
                const root = document.querySelectorAll('[data-slot="terminal"]')[1]
                const screen = root?.querySelector('[data-slot="terminal-screen"]')
                const rows = root?.querySelector(".xterm-rows")
                return screen && rows && getComputedStyle(rows).fontSize === getComputedStyle(screen).fontSize
              },
              undefined,
              { timeout: 2500 },
            )
            .catch(() => {})
          await checkGrid(page, 1, "an off-screen terminal once it scrolls into view")
          await check(page, 1100, "compact dark, scrolled into view", 1)
        },
      },
    ])
    console.log("terminal-check: theme, typing, Escape then Tab, narrow layout and density switches pass")
  },
  { lanes: 3, route: "/?harness=1&demo=terminal" },
)
