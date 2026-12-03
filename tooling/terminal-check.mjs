import { mkdir } from "node:fs/promises"
import { resolve } from "node:path"

import { withShowcaseDemo } from "./showcase-browser.mjs"

const shotsArg = process.argv.find((arg) => arg.startsWith("--screenshots="))
const shots = shotsArg ? resolve(shotsArg.slice(14)) : undefined

const fail = (message) => {
  throw new Error(`terminal-check: ${message}`)
}

async function open(page, width) {
  await page.setViewportSize({ width, height: 900 })
  await page.goto(new URL("?demo=terminal", page.url()).href)
  await page.locator('[data-slot="terminal"][data-status="ready"]').nth(1).waitFor()
  await page.waitForTimeout(100)
}

const setDark = (page, dark) =>
  page.evaluate(async (value) => {
    document.documentElement.classList.toggle("dark", value)
    document.documentElement.dataset.colorScheme = value ? "dark" : "light"
    await new Promise((done) => setTimeout(done, 150))
  }, dark)

const readPaintedAndThemed = (page) =>
  page.evaluate(() => {
    const canvas = new OffscreenCanvas(1, 1).getContext("2d")
    const rgb = (css) => {
      canvas.clearRect(0, 0, 1, 1)
      canvas.fillStyle = "#000"
      canvas.fillStyle = css
      canvas.fillRect(0, 0, 1, 1)
      return [...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3).join(",")
    }
    const root = document.querySelector('[data-slot="terminal"]')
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
  })

async function check(page, width, mode) {
  const state = await readPaintedAndThemed(page)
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

await withShowcaseDemo(async (page) => {
  if (shots) await mkdir(shots, { recursive: true })
  await open(page, 1100)

  const shell = page.locator('[data-slot="terminal"]').first()
  await shell.click()
  await page.keyboard.type("help")
  await page.keyboard.press("Enter")
  await page.keyboard.type("colours")
  await page.keyboard.press("Enter")
  await page.waitForTimeout(100)
  const text = await shell.locator(".xterm-rows").innerText()
  if (!text.includes("Try ls, echo")) fail(`typing help didn't run it: ${text}`)

  const ringOf = (index) =>
    page.evaluate((at) => getComputedStyle(document.querySelectorAll('[data-slot="terminal"]')[at]).boxShadow, index)
  if ((await ringOf(0)).includes("0px 0px 0px 2px")) fail("a click shows the focus ring; only keyboard focus should")

  const focusInShell = () =>
    page.evaluate(() => document.querySelector('[data-slot="terminal"]').contains(document.activeElement))
  await page.keyboard.press("Tab")
  if (!(await focusInShell())) fail("Tab left the terminal; it should go to the shell")
  await page.keyboard.press("Escape")
  await page.keyboard.press("Tab")
  if (await focusInShell()) fail("Escape then Tab kept focus in the terminal")
  if (!(await ringOf(1)).includes("0px 0px 0px 2px")) fail("keyboard focus on the build log shows no focus ring")
  await shell.click()
  if ((await ringOf(1)).includes("0px 0px 0px 2px")) fail("the build log keeps its focus ring after focus left it")

  const scrollbar = () =>
    page.evaluate(() => {
      const bar = document.querySelector('[data-slot="terminal"] .xterm-scrollable-element > .scrollbar.vertical')
      const slider = bar?.querySelector(".slider")
      return bar && slider
        ? {
            track: bar.getBoundingClientRect().width,
            slider: slider.getBoundingClientRect().width,
            opacity: getComputedStyle(bar).opacity,
          }
        : null
    })

  for (const width of [1100, 390]) {
    if (width !== 1100) {
      await open(page, width)
      await shell.click()
      await page.keyboard.type("colours")
      await page.keyboard.press("Enter")
      await shell.hover()
      const shown = await scrollbar()
      if (!shown || shown.track > 8 || shown.slider > 4)
        fail(`the scrollbar is wider than ScrollArea's: ${JSON.stringify(shown)}`)
      await page.mouse.move(0, 0)
      await page.waitForTimeout(1500)
      const idle = await scrollbar()
      if (idle?.opacity !== "0") fail(`the scrollbar stays visible while idle: ${JSON.stringify(idle)}`)
    }
    await shell.click()
    await page.mouse.move(0, 0)
    await setDark(page, false)
    await check(page, width, "light")
    await setDark(page, true)
    await check(page, width, "dark")
  }
  console.log("terminal-check: theme, typing, Escape then Tab and narrow layout pass")
})
