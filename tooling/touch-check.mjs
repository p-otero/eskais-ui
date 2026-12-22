import { existsSync, mkdirSync } from "node:fs"
import { join, resolve } from "node:path"

import { rendered, setAppearance, withShowcase, withSite } from "./showcase-browser.mjs"

const failures = []
const shotsArg = process.argv.find((arg) => arg.startsWith("--screenshots="))
const shots = shotsArg ? resolve(shotsArg.slice("--screenshots=".length)) : undefined
if (shots) mkdirSync(shots, { recursive: true })

function check(label, ok, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${detail ? `: ${detail}` : ""}`)
  if (!ok) failures.push(label)
}

const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true }

async function entryFontSizes(page) {
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += innerHeight / 2) {
      scrollTo(0, y)
      await new Promise(requestAnimationFrame)
    }
    scrollTo(0, 0)
  })
  await page.waitForFunction(() =>
    [...document.querySelectorAll('[data-slot="terminal"]')].every((terminal) =>
      ["ready", "error"].includes(terminal.getAttribute("data-status") ?? ""),
    ),
  )
  return page.evaluate(() => {
    const selector = [
      "input:not([type=hidden], [type=checkbox], [type=radio], [type=range], [type=file], [type=color], [type=button], [type=submit], [type=reset], [type=image])",
      "textarea",
      "select",
      "[contenteditable]:not([contenteditable=false])",
      "[data-slot=select-trigger]",
    ].join(", ")
    return [...document.querySelectorAll(selector)]
      .filter((element) => element.checkVisibility() && !element.closest("[aria-hidden=true], [inert]"))
      .map((element) => ({
        control: `${element.tagName.toLowerCase()}[${element.getAttribute("data-slot") ?? element.className.split(" ")[0]}]`,
        size: Number.parseFloat(getComputedStyle(element).fontSize),
      }))
  })
}

function dialogEntrySizes() {
  const dialog = [...document.querySelectorAll("[role=dialog], [role=alertdialog]")].findLast((d) =>
    d.checkVisibility(),
  )
  if (!dialog) return []
  const selector = [
    "input:not([type=hidden], [type=checkbox], [type=radio], [type=range], [type=file], [type=color], [type=button], [type=submit], [type=reset], [type=image])",
    "textarea",
    "select",
    "[contenteditable]:not([contenteditable=false])",
    "[data-slot=select-trigger]",
  ].join(", ")
  return [...dialog.querySelectorAll(selector)]
    .filter((element) => element.checkVisibility() && element.offsetHeight > 0)
    .map((element) => {
      const scale = element.getBoundingClientRect().height / element.offsetHeight
      return {
        control: `${element.tagName.toLowerCase()}[${element.getAttribute("data-slot") ?? element.className.split(" ")[0]}]`,
        size: Math.round(Number.parseFloat(getComputedStyle(element).fontSize) * scale * 100) / 100,
      }
    })
}

async function checkDialogFields(page, where, triggers) {
  for (const density of ["default", "compact"]) {
    await page.evaluate((value) => {
      if (value === "default") document.documentElement.removeAttribute("data-density")
      else document.documentElement.setAttribute("data-density", value)
    }, density)
    for (const name of triggers) {
      const trigger = page.getByRole("button", { name, exact: true }).first()
      await trigger.scrollIntoViewIfNeeded()
      await trigger.tap()
      const dialog = page.locator("[role=dialog]:visible, [role=alertdialog]:visible").last()
      await dialog.waitFor()
      await dialog
        .locator("input, textarea")
        .first()
        .waitFor({ timeout: 5000 })
        .catch(() => {})
      await page.waitForFunction(() => !document.querySelector("[data-starting-style]"))
      await page.evaluate(() => {
        for (const animation of document.getAnimations()) {
          if (animation.effect?.getTiming().iterations !== Infinity) animation.finish()
        }
      })
      const controls = await page.evaluate(dialogEntrySizes)
      const small = controls.filter((control) => control.size < 16)
      check(
        `phone ${density}, ${where}, ${name}: ${controls.length} text-entry controls are at least 16px`,
        controls.length > 0 && small.length === 0,
        controls.length === 0 ? "none found" : summary(small),
      )
      await page.keyboard.press("Escape")
      await dialog.waitFor({ state: "hidden" })
    }
  }
  await page.evaluate(() => document.documentElement.removeAttribute("data-density"))
}

const matrixTriggers = [
  "Open dialog",
  "Open full dialog",
  "Open form dialog",
  "Open step dialog",
  "Open command palette",
  "Open bottom drawer",
  "Open side drawer",
  "Open side panel",
]

const siteTriggers = [
  "Search docs",
  "Open sheet",
  "Open StepDialog",
  "Open FormDialog",
  "Open bottom Drawer",
  "Open SidePanel sheet",
]

function summary(controls) {
  return [...new Set(controls.map((control) => `${control.control} ${control.size}px`))].join(", ")
}

function desktopSize(control, body) {
  if (control.control.includes("otp-input")) return 16
  if (control.control.includes("cm-content") || control.control.includes("xterm-helper-textarea")) return body
  return 14
}

async function checkNumberLimits(page, where) {
  await page.goto(new URL("?demo=number-limits-check", page.url()).href)
  await rendered(page)
  const press = (locator) => (where === "phone" ? locator.tap() : locator.click())
  const amount = page.getByRole("textbox", { name: "Amount" })
  const share = page.getByRole("textbox", { name: "Share" })
  const saved = page.getByLabel("Saved")
  const held = page.getByLabel("Held")
  const reads = async (label, locator, expected) => {
    const read = () => locator.evaluate((element) => ("value" in element ? element.value : element.textContent))
    const deadline = page.waitForFunction(
      ([element, text]) => (element.value ?? element.textContent) === text,
      [await locator.elementHandle(), expected],
      { timeout: 3000 },
    )
    await deadline.catch(() => {})
    const said = await read()
    check(`${where}, number limits: ${label}`, said === expected, `"${said}"`)
  }
  const retype = async (locator, text) => {
    await press(locator)
    await locator.press("ControlOrMeta+a")
    await page.keyboard.type(text)
  }

  await amount.waitFor()
  await retype(amount, "0")
  await press(share)
  await reads("a typed 0 stays 0 once the field is left", amount, "0")
  await press(page.getByRole("button", { name: "Refund" }))
  await page
    .getByText("Enter 0.01 or more.")
    .waitFor({ timeout: 3000 })
    .catch(() => {})
  check(
    `${where}, number limits: submitting it says the error`,
    (await page.getByText("Enter 0.01 or more.").isVisible()) && (await amount.getAttribute("aria-invalid")) === "true",
  )
  await reads("nothing is sent", saved, "none")
  await reads("the box still says 0", amount, "0")

  await press(amount)
  await amount.hover()
  await page.mouse.wheel(0, -100)
  await reads("a wheel over the form's box changes nothing", amount, "0")
  await amount.press("ArrowUp")
  await reads("an arrow from under the minimum goes to it", amount, "0.01")
  await retype(amount, "12.34")
  await press(page.getByRole("button", { name: "Refund" }))
  await reads("an amount within the limits is sent in cents", saved, "1234")

  await retype(share, "250")
  await reads("a number past the maximum is held as it's typed", held, "250")
  await press(amount)
  await reads("and stays once the field is left", share, "250")
  await press(share)
  await share.press("ArrowDown")
  await reads("an arrow from past the maximum goes to it", held, "100")
  await share.press("ArrowUp")
  await reads("an arrow stops at the maximum", held, "100")
  check(
    `${where}, number limits: the button to go past it is off`,
    (await page.getByRole("button", { name: "More" }).getAttribute("data-disabled")) !== null,
  )
  await press(page.getByRole("button", { name: "Less" }))
  await reads("the other button steps", held, "99")
  await press(share)
  await share.hover()
  await page.mouse.wheel(0, 100)
  await reads("the wheel steps", held, "98")
  for (let turn = 0; turn < 4; turn += 1) await page.mouse.wheel(0, -100)
  await reads("the wheel stops at the maximum", held, "100")
  await retype(share, "-5")
  await reads("a typed minus isn't dropped", held, "-5")

  await page.evaluate(() => navigator.clipboard.writeText("1,250.5"))
  await share.press("ControlOrMeta+a")
  await share.press("ControlOrMeta+v")
  await reads("a pasted number past the maximum is held", held, "1250.5")
  await share.press("End")
  await reads("End goes to the maximum", held, "100")
  const inputMode = await amount.getAttribute("inputmode")
  check(`${where}, number limits: the box asks for the decimal keypad`, inputMode === "decimal", inputMode ?? "none")
}

const kinds = [
  "input[input]",
  "textarea[textarea]",
  "button[select-trigger]",
  "input[combobox-input]",
  "input[autocomplete-input]",
  "input[password-input-control]",
  "input[number-input-control]",
  "input[otp-input-control]",
  "input[color-picker-input]",
  "input[date-picker-input]",
  "input[time-input-segment]",
  "select[native-select]",
  "div[cm-content]",
  "textarea[xterm-helper-textarea]",
]

await withShowcase(async (page) => {
  const browser = page.context().browser()

  for (const [theme, body] of [
    ["default", 14],
    ["compact", 13],
  ]) {
    if (theme === "compact") await setAppearance(page, "compact", "light")
    const changed = (await entryFontSizes(page)).filter((control) => control.size !== desktopSize(control, body))
    check(`desktop ${theme}: text-entry controls keep their size`, changed.length === 0, summary(changed))
  }

  const desktop = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] })
  const wide = await desktop.newPage()
  await wide.goto(page.url())
  await checkNumberLimits(wide, "desktop")
  await desktop.close()

  const context = await browser.newContext({ ...phone, permissions: ["clipboard-read", "clipboard-write"] })
  const touch = await context.newPage()
  await touch.goto(page.url())
  await rendered(touch)
  check(
    "phone: the pointer is coarse",
    await touch.evaluate(() => matchMedia("(pointer: coarse)").matches && navigator.maxTouchPoints > 0),
  )
  if (shots) {
    // Workaround: a screenshot taller than the viewport resizes it and drops the touch emulation, so keep to the viewport.
    await touch.getByRole("region", { name: "Form", exact: true }).getByRole("textbox").first().scrollIntoViewIfNeeded()
    await touch.evaluate(() => scrollBy(0, -120))
    await touch.screenshot({ path: join(shots, "touch-form-phone.png"), animations: "disabled" })
    console.log(`     ${join(shots, "touch-form-phone.png")}`)
  }
  for (const theme of ["default", "compact"]) {
    if (theme === "compact") await setAppearance(touch, "compact", "light")
    const controls = await entryFontSizes(touch)
    const small = controls.filter((control) => control.size < 16)
    check(
      `phone ${theme}: ${controls.length} text-entry controls are at least 16px`,
      small.length === 0,
      summary(small),
    )
    const missing = kinds.filter((kind) => !controls.some((control) => control.control === kind))
    check(`phone ${theme}: every kind of text-entry control was measured`, missing.length === 0, missing.join(", "))
  }

  await touch.getByRole("button", { name: "Search commands" }).click()
  const commandInput = touch.getByRole("combobox", { name: "Run a command" })
  await commandInput.waitFor()
  const commandSize = await commandInput.evaluate((element) => Number.parseFloat(getComputedStyle(element).fontSize))
  check("phone: the command palette's input is at least 16px", commandSize >= 16, `${commandSize}px`)
  await touch.keyboard.press("Escape")

  await touch.goto(new URL("?demo=dialog-matrix-check&content=short", page.url()).href)
  await rendered(touch)
  await checkDialogFields(touch, "dialogs", matrixTriggers)

  await checkNumberLimits(touch, "phone")

  for (const width of [320, 390]) {
    await touch.setViewportSize({ width, height: 844 })
    for (const query of ["action", "overflow", "action&overflow"]) {
      await touch.goto(new URL(`?demo=mobile-nav-floating&${query}`, page.url()).href)
      await rendered(touch)
      const targets = await touch.evaluate(() =>
        [...document.querySelectorAll("[data-mobile-nav] a, [data-mobile-nav] button")]
          .filter((element) => element.checkVisibility() && element.getBoundingClientRect().width > 0)
          .map((element) => ({ name: element.textContent, box: element.getBoundingClientRect() }))
          .map(({ name, box }) => ({ name, width: box.width, height: box.height })),
      )
      const small = targets.filter((target) => target.width < 44 || target.height < 44)
      check(
        `phone ${width}px, floating MobileNav ${query}: ${targets.length} targets are at least 44px`,
        targets.length >= 6 && small.length === 0,
        small.map((target) => `${target.name} ${target.width}×${target.height}`).join(", "),
      )
    }
  }

  const viewport = await touch.evaluate(() => document.querySelector("meta[name=viewport]")?.getAttribute("content"))
  check(
    "the viewport meta allows pinch-zoom",
    !/maximum-scale|user-scalable\s*=\s*(no|0)/i.test(viewport ?? ""),
    viewport ?? "no viewport meta",
  )
  await context.close()
})

if (existsSync(resolve(import.meta.dirname, "..", "apps", "site", "dist", "debug", "viewport", "index.html"))) {
  await withSite(async (page) => {
    const context = await page.context().browser().newContext(phone)
    const touch = await context.newPage()
    await touch.goto(new URL("debug/viewport/", page.url()).href)
    await rendered(touch)
    const fields = await touch.evaluate(() => document.querySelectorAll("main input, main textarea").length)
    check("site /debug/viewport/: the page itself has no field outside its dialogs", fields === 0, String(fields))
    await checkDialogFields(touch, "site /debug/viewport/", siteTriggers)
    await context.close()
  })
} else {
  console.log("skip the site's /debug/viewport/ page: run `bun run build:site` first")
}

if (failures.length > 0) {
  console.error(`\n${failures.length} touch check(s) failed`)
  process.exit(1)
}
