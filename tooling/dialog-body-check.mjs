import { webkit } from "playwright"

import { withShowcaseDemo } from "./showcase-browser.mjs"

const failures = []
const onWebkit = process.argv.includes("--engine=webkit")

function check(label, ok, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${detail ? `: ${detail}` : ""}`)
  if (!ok) failures.push(label)
}

const viewports = [
  { name: "desktop", viewport: { width: 1100, height: 800 } },
  { name: "390px", viewport: { width: 390, height: 700 }, hasTouch: true, isMobile: !onWebkit },
]

const dialogs = [
  { trigger: "Open long dialog", scrolls: true },
  { trigger: "Open long form dialog", scrolls: true },
  { trigger: "Open short dialog", scrolls: false },
]

function measureEnd() {
  const dialog = [...document.querySelectorAll("[role=dialog]")].findLast((element) => element.checkVisibility())
  const body = dialog.querySelector("[data-slot=dialog-body]")
  const footer = dialog.querySelector("[data-slot=dialog-footer], [data-slot=form-actions]")
  const inset = Number.parseFloat(getComputedStyle(body).paddingLeft)
  body.scrollTop = body.scrollHeight
  const end = body.lastElementChild.getBoundingClientRect().bottom
  return {
    inset,
    overflows: body.scrollHeight > body.clientHeight + 1,
    endToFooter: footer.getBoundingClientRect().top - end,
    endToBodyEdge: body.getBoundingClientRect().bottom - end,
  }
}

function measureFocused() {
  const dialog = [...document.querySelectorAll("[role=dialog]")].findLast((element) => element.checkVisibility())
  const body = dialog.querySelector("[data-slot=dialog-body]")
  const field = document.activeElement
  const box = body.getBoundingClientRect()
  const rect = field.getBoundingClientRect()
  return {
    inBody: body.contains(field),
    above: rect.top - box.top,
    below: box.bottom - rect.bottom,
    contentScrolled: dialog.scrollTop,
  }
}

async function checkDialog(page, name, { trigger, scrolls }) {
  const label = `${trigger.replace("Open ", "")} (${name})`
  await page.getByRole("button", { name: trigger, exact: true }).click()
  const dialog = page.getByRole("dialog").last()
  await dialog.waitFor()
  await page.waitForTimeout(400)
  const end = await page.evaluate(measureEnd)
  check(`${label}: its body ${scrolls ? "scrolls" : "fits"}`, end.overflows === scrolls)
  if (scrolls) {
    check(
      `${label}: scrolled to the end, the last field ends the inset above the body's edge`,
      end.endToBodyEdge >= end.inset - 0.5,
      `${end.endToBodyEdge.toFixed(1)}px, inset ${String(end.inset)}px`,
    )
    check(
      `${label}: scrolled to the end, the last field ends at least the inset above the footer`,
      end.endToFooter >= end.inset - 0.5,
      `${end.endToFooter.toFixed(1)}px`,
    )
    await page.evaluate(() => {
      const body = [...document.querySelectorAll("[role=dialog] [data-slot=dialog-body]")].findLast((element) =>
        element.checkVisibility(),
      )
      body.scrollTop = 0
    })
    await dialog.getByLabel("Last note").focus()
    await page.waitForTimeout(100)
    const focused = await page.evaluate(measureFocused)
    check(
      `${label}: a focused last field is in full view, the inset above the body's edge`,
      focused.inBody && focused.above >= 0 && focused.below >= end.inset - 0.5,
      `${focused.below.toFixed(1)}px below it`,
    )
    check(
      `${label}: only the body scrolled to it`,
      focused.contentScrolled === 0,
      `${String(focused.contentScrolled)}px`,
    )
  } else {
    check(
      `${label}: a body that fits adds no space before the footer`,
      end.endToBodyEdge <= 0.5,
      `${end.endToBodyEdge.toFixed(1)}px`,
    )
  }
  await page.keyboard.press("Escape")
  await dialog.waitFor({ state: "hidden" })
}

await withShowcaseDemo(async (page) => {
  const browser = onWebkit ? await webkit.launch() : page.context().browser()
  const url = `${new URL(page.url()).origin}/?demo=dialog-body-check`
  for (const { name, ...options } of viewports) {
    // oxlint-disable-next-line no-await-in-loop -- one viewport at a time
    const context = await browser.newContext(options)
    // oxlint-disable-next-line no-await-in-loop -- one viewport at a time
    const tab = await context.newPage()
    // oxlint-disable-next-line no-await-in-loop -- one viewport at a time
    await tab.goto(url)
    for (const dialog of dialogs) {
      // oxlint-disable-next-line no-await-in-loop -- one dialog open at a time
      await checkDialog(tab, name, dialog)
    }
    // oxlint-disable-next-line no-await-in-loop -- one viewport at a time
    await context.close()
  }
  if (onWebkit) await browser.close()
})

if (failures.length > 0) {
  console.error(`\n${String(failures.length)} dialog body check(s) failed`)
  process.exit(1)
}
