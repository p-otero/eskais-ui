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
  const header = dialog.querySelector("[data-slot=dialog-header]").getBoundingClientRect()
  const inset = Number.parseFloat(getComputedStyle(body).paddingLeft)
  body.scrollTop = 0
  const start = body.firstElementChild.getBoundingClientRect().top - header.bottom
  body.scrollTop = body.scrollHeight
  const end = body.lastElementChild.getBoundingClientRect().bottom
  return {
    inset,
    overflows: body.scrollHeight > body.clientHeight + 1,
    gap: Number.parseFloat(getComputedStyle(dialog).rowGap),
    startToHeader: start,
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

function measureRoomForFocusRing() {
  const dialog = [...document.querySelectorAll("[role=dialog]")].findLast((element) => element.checkVisibility())
  const body = dialog.querySelector("[data-slot=dialog-body]")
  const room = []
  for (const [field, scrollTop] of [
    [body.firstElementChild, 0],
    [body.lastElementChild, body.scrollHeight],
  ]) {
    body.scrollTop = scrollTop
    const rect = field.getBoundingClientRect()
    for (let clip = body; clip !== dialog; clip = clip.parentElement) {
      if (getComputedStyle(clip).overflow === "visible") continue
      const box = clip.getBoundingClientRect()
      room.push(rect.left - box.left, box.right - rect.right, rect.top - box.top, box.bottom - rect.bottom)
    }
  }
  body.scrollTop = 0
  return Math.min(...room)
}

async function settleDialog(page) {
  await page
    .waitForFunction(() => !document.querySelector("[role=dialog][data-starting-style]"), undefined, { timeout: 2000 })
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
}

async function checkDialog(page, name, { trigger, scrolls }) {
  const label = `${trigger.replace("Open ", "")} (${name})`
  await page.getByRole("button", { name: trigger, exact: true }).click()
  const dialog = page.getByRole("dialog").last()
  await dialog.waitFor()
  await settleDialog(page)
  const end = await page.evaluate(measureEnd)
  check(`${label}: its body ${scrolls ? "scrolls" : "fits"}`, end.overflows === scrolls)
  check(
    `${label}: its first field starts one gap below the header`,
    Math.abs(end.startToHeader - end.gap) <= 0.5,
    `${end.startToHeader.toFixed(1)}px, gap ${String(end.gap)}px`,
  )
  const ringRoom = await page.evaluate(measureRoomForFocusRing)
  check(
    `${label}: a focus ring on its first or last field isn't clipped on any side`,
    ringRoom >= 4,
    `${ringRoom.toFixed(1)}px of room`,
  )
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
    await page.evaluate(
      () =>
        new Promise((done) => {
          requestAnimationFrame(() => requestAnimationFrame(() => done()))
        }),
    )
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
      Math.abs(end.endToFooter - end.gap) <= 0.5,
      `${end.endToFooter.toFixed(1)}px, gap ${String(end.gap)}px`,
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
