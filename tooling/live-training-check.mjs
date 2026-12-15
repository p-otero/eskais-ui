/* oxlint-disable no-await-in-loop -- each phone, look and keyboard model is set, measured and reset on one page */
import { mkdirSync } from "node:fs"
import { createRequire } from "node:module"
import { join, resolve } from "node:path"

import { rendered, withShowcaseE2E } from "./showcase-browser.mjs"

const axePath = createRequire(import.meta.url).resolve("axe-core/axe.min.js")
const shotsArg = process.argv.find((arg) => arg.startsWith("--screenshots="))
const shots = shotsArg ? resolve(shotsArg.slice("--screenshots=".length)) : undefined
if (shots) mkdirSync(shots, { recursive: true })
const failures = []

function check(label, ok, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${detail ? `: ${detail}` : ""}`)
  if (!ok) failures.push(label)
}

const phones = [
  { name: "390", viewport: { width: 390, height: 844 } },
  { name: "320", viewport: { width: 320, height: 568 } },
]

function simulateViewport({ height, offsetTop = 0, innerHeight: reported }) {
  // oxlint-disable-next-line unicorn/consistent-function-scoping -- runs in the page, which can't see module scope
  const define = (target, key, value) =>
    value !== undefined && Object.defineProperty(target, key, { configurable: true, get: () => value })
  const own = Object.getOwnPropertyDescriptor(window, "innerHeight")
  globalThis.restoreSimulatedViewport = () => {
    for (const key of ["height", "offsetTop"]) delete visualViewport[key]
    if (own) Object.defineProperty(window, "innerHeight", own)
    visualViewport.dispatchEvent(new Event("resize"))
    dispatchEvent(new Event("resize"))
  }
  define(visualViewport, "height", height)
  define(visualViewport, "offsetTop", offsetTop)
  define(window, "innerHeight", reported)
  visualViewport.dispatchEvent(new Event("resize"))
  visualViewport.dispatchEvent(new Event("scroll"))
}

const frames = (page) =>
  page.evaluate(async () => {
    for (let frame = 0; frame < 4; frame += 1) await new Promise(requestAnimationFrame)
  })

async function open(page, query = "", setup) {
  await page.goto(`${new URL(page.url()).origin}/?demo=live-training${query}`)
  await rendered(page)
  await page.getByRole("region", { name: "Session" }).waitFor()
  if (setup) await page.evaluate(setup)
  await frames(page)
}

const look = ({ mode, theme, dir }) => {
  const html = document.documentElement
  html.classList.toggle("dark", mode === "dark")
  html.classList.toggle("light", mode !== "dark")
  html.dataset.colorScheme = mode
  if (theme) html.dataset.theme = theme
  else delete html.dataset.theme
  html.dir = dir ?? "ltr"
}

async function appear(page, options) {
  await page.evaluate(look, options)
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

const geometry = () => {
  const bar = document.querySelector('[data-slot="mobile-action-bar"]').getBoundingClientRect()
  const nav = document.querySelector('[data-slot="mobile-nav"]')?.getBoundingClientRect()
  return {
    bar: { top: bar.top, bottom: bar.bottom, height: bar.height },
    nav: nav && { top: nav.top },
    viewport: document.documentElement.clientHeight,
    sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  }
}

const smallTargets = () => {
  const controls = [...document.querySelectorAll("main button, main [role=checkbox], [data-slot=set-table-cell]")]
  return controls
    .filter((control) => control.checkVisibility() && control.getBoundingClientRect().width > 1)
    .filter((control) => !control.matches("[data-slot=dialog-trigger]"))
    .flatMap((control) => {
      const box = control.getBoundingClientRect()
      const hit = getComputedStyle(control, "::before")
      const pseudo = control.classList.contains("touch-target")
      const width = Math.max(box.width, pseudo ? Number.parseFloat(hit.width) || 0 : 0)
      const height = Math.max(box.height, pseudo ? Number.parseFloat(hit.height) || 0 : 0)
      const name = control.getAttribute("aria-label") ?? control.textContent
      return width < 44 || height < 44 ? [`${name} ${String(Math.round(width))}×${String(Math.round(height))}`] : []
    })
}

async function axeClean(page, label) {
  if (!(await page.evaluate(() => "axe" in window))) await page.addScriptTag({ path: axePath })
  const violations = await page.evaluate(async () => {
    const result = await window.axe.run(document, {
      runOnly: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa", "best-practice"],
    })
    return result.violations.map(
      (violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(" | ")}`,
    )
  })
  check(`${label}: 0 axe violations`, violations.length === 0, violations.join("; "))
}

async function shot(page, name) {
  if (!shots) return
  await page.screenshot({ path: join(shots, name) })
  console.log(`     ${join(shots, name)}`)
}

async function layoutShift(page) {
  return page.evaluate(
    () =>
      new Promise((done) => {
        let total = 0
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) if (!entry.hadRecentInput) total += entry.value
        }).observe({ type: "layout-shift", buffered: true })
        setTimeout(() => done(total), 200)
      }),
  )
}

async function checkLayout(page, phone) {
  const { name } = phone
  await open(page)
  const cls = await layoutShift(page)
  check(`${name}: nothing moves while it loads`, cls < 0.001, String(cls))
  const rest = await page.evaluate(geometry)
  check(`${name}: nothing overflows sideways`, rest.sideways <= 0, `${String(rest.sideways)}px`)
  check(
    `${name}: the bar is at the bottom`,
    Math.abs(rest.bar.bottom - rest.viewport) < 1,
    `${String(rest.bar.bottom)} of ${String(rest.viewport)}`,
  )
  const small = await page.evaluate(smallTargets)
  check(`${name}: every target is at least 44px`, small.length === 0, small.join(", "))
  const sizes = await page
    .locator("main input:not([type=hidden])")
    .evaluateAll((all) =>
      all.filter((input) => input.offsetWidth > 1).map((input) => Number.parseFloat(getComputedStyle(input).fontSize)),
    )
  check(`${name}: text entry is at least 16px`, Math.min(...sizes) >= 16, sizes.join(" "))
  const clipped = await page
    .locator('[data-slot="set-table-cell"]')
    .evaluateAll((all) => all.filter((input) => input.scrollWidth > input.clientWidth + 1).map((input) => input.value))
  check(`${name}: no cell clips its number`, clipped.length === 0, clipped.join(", "))
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight))
  await frames(page)
  const end = await page.evaluate(() => {
    const last = document.querySelector('textarea[name="notes"]').getBoundingClientRect()
    const bar = document.querySelector('[data-slot="mobile-action-bar"]').getBoundingClientRect()
    return bar.top - last.bottom
  })
  check(`${name}: the page ends above the bar`, end >= 0, `${String(Math.round(end))}px clear`)

  await open(page, "&nav")
  const withNav = await page.evaluate(geometry)
  check(
    `${name}: with a MobileNav the bar sits on it`,
    Math.abs(withNav.bar.bottom - withNav.nav.top) < 1,
    `bar ends ${String(withNav.bar.bottom)}, nav starts ${String(withNav.nav.top)}`,
  )
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight))
  await frames(page)
  const clear = await page.evaluate(() => {
    const last = document.querySelector('textarea[name="notes"]').getBoundingClientRect()
    return document.querySelector('[data-slot="mobile-action-bar"]').getBoundingClientRect().top - last.bottom
  })
  check(`${name}: and the page still ends above it`, clear >= 0, `${String(Math.round(clear))}px clear`)
  await shot(page, `live-training-${name}-nav.png`)

  await open(page)
  await appear(page, { mode: "light", dir: "rtl" })
  const rtl = await page.evaluate(geometry)
  check(`${name} rtl: nothing overflows sideways`, rtl.sideways <= 0, `${String(rtl.sideways)}px`)
  await shot(page, `live-training-${name}-rtl.png`)
}

const keyboards = [
  { name: "keyboard up", visible: 0.55 },
  { name: "keyboard up, visible part scrolled", visible: 0.5, offsetTop: 0.12 },
]

async function checkKeyboard(page, phone) {
  const { height } = phone.viewport
  for (const model of keyboards) {
    const label = `${phone.name} ${model.name}`
    const simulated = {
      height: Math.round(height * model.visible),
      offsetTop: Math.round(height * (model.offsetTop ?? 0)),
    }
    for (const field of ["Set 4, reps", "Session notes", "Time"]) {
      await open(page)
      const input = page.getByRole("textbox", { name: field, exact: true })
      await input.tap()
      await page.evaluate(simulateViewport, simulated)
      await frames(page)
      const result = await page.evaluate(() => {
        const bar = document.querySelector('[data-slot="mobile-action-bar"]').getBoundingClientRect()
        const focused = document.activeElement.getBoundingClientRect()
        const bottom = visualViewport.offsetTop + visualViewport.height
        return { bar: bar.bottom, top: bar.top, field: focused.bottom, fieldTop: focused.top, bottom }
      })
      const where = JSON.stringify(result)
      check(
        `${label}, ${field}: the bar ends where the keyboard starts`,
        Math.abs(result.bar - result.bottom) < 1,
        where,
      )
      check(`${label}, ${field}: the field is clear of the bar`, result.field <= result.top + 0.5, where)
      if (field === "Set 4, reps")
        await shot(page, `live-training-${phone.name}-${model.offsetTop ? "keyboard-panned" : "keyboard"}.png`)
      await page.evaluate(() => globalThis.restoreSimulatedViewport())
      await frames(page)
      const after = await page.evaluate(geometry)
      check(`${label}, ${field}: it comes back down`, Math.abs(after.bar.bottom - after.viewport) < 1)
    }
  }

  await open(page, "&typing=hide")
  await page.getByRole("textbox", { name: "Session notes" }).tap()
  await page.evaluate(simulateViewport, { height: Math.round(height * 0.55) })
  await frames(page)
  const hidden = await page.evaluate(
    () => getComputedStyle(document.querySelector('[data-slot="mobile-action-bar"]')).visibility,
  )
  check(`${phone.name}: whileTyping="hide" hides the bar`, hidden === "hidden", hidden)

  for (const model of [
    { name: "innerHeight stale", visible: 0.88, innerHeight: 0.88 },
    { name: "offsetTop left by a closed keyboard", visible: 1, offsetTop: 0.4 },
  ]) {
    await open(page)
    await page.evaluate(simulateViewport, {
      height: Math.round(height * model.visible),
      offsetTop: Math.round(height * (model.offsetTop ?? 0)),
      innerHeight: model.innerHeight && Math.round(height * model.innerHeight),
    })
    await frames(page)
    const still = await page.evaluate(geometry)
    check(
      `${phone.name} ${model.name}: not taken for a keyboard`,
      Math.abs(still.bar.bottom - still.viewport) < 1,
      String(still.bar.bottom),
    )
  }
}

async function checkLayers(page, phone) {
  await open(page)
  await page.getByRole("button", { name: "Add note" }).tap()
  const dialog = page.getByRole("dialog", { name: "Note" })
  await dialog.waitFor()
  await dialog.getByRole("textbox").tap()
  await page.evaluate(simulateViewport, { height: Math.round(phone.viewport.height * 0.55) })
  await frames(page)
  const inDialog = await page.evaluate(geometry)
  check(
    `${phone.name}: typing in a dialog leaves the bar where it was`,
    Math.abs(inDialog.bar.bottom - inDialog.viewport) < 1,
    String(inDialog.bar.bottom),
  )
  const covered = await page.evaluate(() => {
    const bar = document.querySelector('[data-slot="mobile-action-bar"]').getBoundingClientRect()
    const top = document.elementFromPoint(bar.left + bar.width / 2, bar.bottom - 8)
    return top !== null && !top.closest('[data-slot="mobile-action-bar"]')
  })
  check(`${phone.name}: the dialog's layer covers the bar`, covered)

  await open(page)
  await page.getByRole("button", { name: "Finish session" }).tap()
  const toast = page.locator('[data-slot="toast"]')
  await toast.waitFor()
  await page
    .waitForFunction(() => !document.querySelector('[data-slot="toast"][data-starting-style]'), undefined, {
      timeout: 2000,
    })
    .catch(() => {})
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
  const [toastBox, bar] = [await toast.boundingBox(), await page.evaluate(geometry)]
  check(
    `${phone.name}: a toast shows above the bar`,
    toastBox.y + toastBox.height <= bar.bar.top + 0.5,
    `${String(toastBox.y + toastBox.height)} over ${String(bar.bar.top)}`,
  )
}

async function checkTouch(page, phone) {
  await open(page)
  const changes = () => page.getByTestId("log").textContent()
  await page.getByRole("textbox", { name: "Set 3, weight" }).tap()
  await page.keyboard.type("65")
  await page.getByRole("button", { name: "Repeat last" }).tap()
  check(`${phone.name}: repeat is one change, draft included`, (await changes()) === "repeat:3", await changes())
  await page.getByRole("textbox", { name: "Set 3, weight" }).tap()
  await page.keyboard.type("65")
  await page.getByRole("checkbox", { name: "Set 3, done" }).tap()
  await frames(page)
  check(`${phone.name}: done is one change, draft included`, (await changes()) === "repeat:3 done:3", await changes())
  const value = await page.getByRole("textbox", { name: "Set 3, weight" }).inputValue()
  check(`${phone.name}: and the typed number is in it`, value === "65", value)
  await page.getByRole("button", { name: "Add set" }).tap()
  await page.getByRole("textbox", { name: "Set 5, weight" }).waitFor()
  const focused = await page.evaluate(() => document.activeElement?.getAttribute("aria-label"))
  check(`${phone.name}: adding by touch opens no keyboard`, focused !== "Set 5, weight", String(focused))
  await page.getByRole("textbox", { name: "Set 4, weight" }).tap()
  const increase = page.getByRole("button", { name: "Increase Set 4, weight" })
  await increase.tap()
  await increase.tap()
  await frames(page)
  const stepped = await page.getByRole("textbox", { name: "Set 4, weight" }).inputValue()
  check(`${phone.name}: two taps on + are two steps`, stepped === "65", stepped)
  const keeps = await page.evaluate(() => document.activeElement?.getAttribute("aria-label"))
  check(`${phone.name}: the steps keep the cell's focus`, keeps === "Set 4, weight", String(keeps))
}

async function checkLooks(page, phone) {
  for (const theme of [undefined, "compact", "glass", "liquid"]) {
    for (const mode of ["light", "dark"]) {
      const label = `${phone.name} ${theme ?? "default"} ${mode}`
      await open(page, "&paused")
      await appear(page, { mode, theme })
      await axeClean(page, label)
      const sideways = (await page.evaluate(geometry)).sideways
      check(`${label}: nothing overflows sideways`, sideways <= 0)
      await shot(page, `live-training-${phone.name}-${theme ?? "default"}-${mode}.png`)
      if (theme === undefined) {
        await page.getByRole("textbox", { name: "Set 4, reps" }).tap()
        await page.evaluate(simulateViewport, { height: Math.round(phone.viewport.height * 0.55) })
        await frames(page)
        await shot(page, `live-training-${phone.name}-${mode}-keyboard.png`)
        await page.evaluate(() => globalThis.restoreSimulatedViewport())
      }
    }
  }
}

async function checkWide(page) {
  await page.setViewportSize({ width: 1100, height: 800 })
  await open(page)
  const position = () =>
    page.evaluate(() => getComputedStyle(document.querySelector('[data-slot="mobile-action-bar"]')).position)
  const plain = await position()
  check("wide: a plain block in the page", plain === "static", plain)
  await open(page, "&always")
  const fixed = await position()
  check("wide, always: fixed", fixed === "fixed", fixed)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: "reduce" })
  await open(page)
  const duration = await page.evaluate(
    () => getComputedStyle(document.querySelector('[data-slot="timer-bar-progress"]')).transitionDuration,
  )
  check("reduced motion: the timer's line jumps", Number.parseFloat(duration) <= 0.01, duration)
  await page.emulateMedia({ reducedMotion: "no-preference" })
}

async function withPhonePage(browser, origin, phone, run) {
  const context = await browser.newContext({
    viewport: phone.viewport,
    deviceScaleFactor: 3,
    hasTouch: true,
    isMobile: true,
  })
  const touch = await context.newPage()
  touch.setDefaultTimeout(15_000)
  const errors = []
  touch.on("pageerror", (error) => errors.push(error.message))
  touch.on("console", (message) => message.type() === "error" && errors.push(message.text()))
  try {
    await touch.goto(`${origin}/?demo=blank`)
    await run(touch)
  } finally {
    await context.close()
  }
  return errors
}

await withShowcaseE2E(
  async ({ e2e, origin, browser }) => {
    const phoneResults = await Promise.all([
      ...phones.map(async (phone) => ({
        phone,
        errors: await withPhonePage(browser, origin, phone, async (touch) => {
          await checkLayout(touch, phone)
          await checkKeyboard(touch, phone)
          await checkLayers(touch, phone)
          await checkTouch(touch, phone)
        }),
      })),
      ...phones.map(async (phone) => ({
        phone,
        errors: await withPhonePage(browser, origin, phone, (touch) => checkLooks(touch, phone)),
      })),
      e2e.assertFlows([{ id: "wide", autoReset: false, run: ({ page }) => checkWide(page) }]),
    ])
    for (const phone of phones) {
      const errors = phoneResults.filter((entry) => entry && entry.phone === phone).flatMap((entry) => entry.errors)
      check(`${phone.name}: no console errors`, errors.length === 0, errors.join("; "))
    }
  },
  { lanes: 1, route: "/?harness=1&demo=live-training" },
)

if (failures.length > 0) {
  console.error(`\n${String(failures.length)} live training check(s) failed`)
  process.exit(1)
}
