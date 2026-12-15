import { withShowcaseDemo } from "./showcase-browser.mjs"

const failures = []

function check(label, ok, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${detail ? `: ${detail}` : ""}`)
  if (!ok) failures.push(label)
}

async function center(locator) {
  const box = await locator.boundingBox()
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

function typography(locator) {
  return locator.evaluate((element) => {
    const style = getComputedStyle(element)
    return {
      textAlign: style.textAlign,
      textTransform: style.textTransform,
      whiteSpace: style.whiteSpace,
      letterSpacing: style.letterSpacing,
      fontFamily: style.fontFamily,
      fontSize: style.fontSize,
      lineHeight: style.lineHeight,
      fontWeight: style.fontWeight,
    }
  })
}

await withShowcaseDemo(async (page) => {
  await page.goto(`${new URL(page.url()).origin}/?demo=popover-check`)
  const trigger = page.getByRole("button", { name: "Hover for criteria" })
  const hovered = page.getByRole("dialog", { name: "Hover criteria" })
  const start = await center(trigger)
  await page.mouse.move(start.x, start.y)
  // oxlint-disable-next-line eskais/no-fixed-wait -- negative assertion: confirms the hover popover stays closed before its open delay
  await page.waitForTimeout(50)
  check("hover: nothing opens before the delay", !(await hovered.isVisible()))
  await hovered.waitFor()
  check("hover: opening leaves focus where it was", await page.evaluate(() => document.activeElement === document.body))
  const inside = await center(page.getByRole("button", { name: "Close criteria" }))
  await page.mouse.move(inside.x, inside.y, { steps: 8 })
  // oxlint-disable-next-line eskais/no-fixed-wait -- negative assertion: confirms the popover stays open past its close delay after crossing into it
  await page.waitForTimeout(400)
  check("hover: crossing into the popover keeps it open", await hovered.isVisible())
  const away = await center(page.getByText("Somewhere else on the page"))
  await page.mouse.move(away.x + 300, away.y, { steps: 8 })
  await hovered.waitFor({ state: "hidden" })
  check("hover: leaving it closes it", true)

  await trigger.focus()
  // oxlint-disable-next-line eskais/no-fixed-wait -- negative assertion: confirms keyboard focus alone does not open the hover popover
  await page.waitForTimeout(300)
  check("hover: keyboard focus alone doesn't open it", !(await hovered.isVisible()))
  await page.keyboard.press("Enter")
  await hovered.waitFor()
  check(
    "hover: Enter opens it and moves focus in",
    await hovered.evaluate((element) => element.contains(document.activeElement)),
  )
  await page.keyboard.press("Escape")
  await hovered.waitFor({ state: "hidden" })

  const browser = page.context().browser()
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  const touch = await context.newPage()
  await touch.goto(page.url())
  await touch.getByRole("button", { name: "Hover for criteria" }).tap()
  await touch.getByRole("dialog", { name: "Hover criteria" }).waitFor()
  check("hover: a tap opens it on a touch screen", true)
  await context.close()

  await page.getByRole("button", { name: "Open task" }).click()
  const task = page.getByRole("dialog", { name: "Task with an open popover" })
  await task.waitFor()
  const popover = page.getByRole("dialog", { name: "Acceptance criteria" })
  await popover.waitFor({ timeout: 2000 }).catch(() => {})
  await page.evaluate(
    () =>
      new Promise((done) => {
        requestAnimationFrame(() => requestAnimationFrame(() => done()))
      }),
  )
  check("defaultOpen in a dialog: the popover is open after the dialog took focus", await popover.isVisible())
  check(
    "defaultOpen in a dialog: the dialog holds focus",
    await task.evaluate((element) => element === document.activeElement),
  )
  await page.getByRole("button", { name: "After the popover" }).focus()
  await popover.waitFor({ state: "hidden", timeout: 2000 }).catch(() => {})
  check("defaultOpen in a dialog: focus leaving it then closes it", !(await popover.isVisible()))
  await page.keyboard.press("Escape")
  await task.waitFor({ state: "hidden" })

  await page.goto(`${new URL(page.url()).origin}/?demo=task-dialog&task=T-121&acceptance=1`)
  await page.getByRole("dialog", { name: /Back off webhook retries/ }).waitFor()
  await page
    .getByRole("dialog", { name: "Acceptance" })
    .waitFor({ timeout: 2000 })
    .catch(() => {})
  check(
    "task dialog: AcceptancePopover open from the start shows its criteria",
    await page.getByRole("dialog", { name: "Acceptance" }).isVisible(),
  )

  await page.goto(`${new URL(page.url()).origin}/?demo=popup-typography-check`)
  const reference = await page.locator('[data-slot="body-reference"]').evaluate((element) => {
    const style = getComputedStyle(element)
    return { fontSize: style.fontSize, lineHeight: style.lineHeight }
  })
  const startAligned = (label, style) => {
    check(`${label}: text-align start`, style.textAlign === "start", style.textAlign)
    check(`${label}: no text-transform`, style.textTransform === "none", style.textTransform)
    check(`${label}: wraps`, style.whiteSpace === "normal", style.whiteSpace)
    check(`${label}: normal letter spacing`, style.letterSpacing === "normal", style.letterSpacing)
    check(
      `${label}: body size`,
      style.fontSize === reference.fontSize && style.lineHeight === reference.lineHeight,
      `${style.fontSize}/${style.lineHeight}`,
    )
  }

  await page.getByRole("button", { name: "Delete order" }).click()
  const confirm = page.getByRole("alertdialog", { name: "Delete SO-1042?" })
  await confirm.waitFor()
  startAligned("confirm dialog in a styled cell", await typography(confirm))
  const description = await typography(page.getByText("The order and its lines go away for good."))
  check("confirm dialog description: text-align start", description.textAlign === "start", description.textAlign)
  check("confirm dialog description: not uppercase", description.textTransform === "none", description.textTransform)
  const titleGap = await page.getByRole("heading", { name: "Delete SO-1042?" }).evaluate((heading) => {
    const range = document.createRange()
    range.selectNodeContents(heading)
    return range.getBoundingClientRect().left - heading.getBoundingClientRect().left
  })
  check("confirm dialog: the title's text starts at its start edge", Math.abs(titleGap) < 2, `${titleGap}px in`)
  await page.keyboard.press("Escape")
  await confirm.waitFor({ state: "hidden" })

  await page.getByRole("button", { name: "Order actions" }).click()
  const menu = page.getByRole("menu")
  await menu.waitFor()
  startAligned("menu in a styled cell", await typography(menu))
  const item = await typography(page.getByRole("menuitem", { name: "Duplicate order" }))
  check("menu item: text-align start", item.textAlign === "start", item.textAlign)
  check("menu item: not uppercase", item.textTransform === "none", item.textTransform)
  await page.keyboard.press("Escape")
})

if (failures.length > 0) {
  console.error(`\n${failures.length} popover check(s) failed`)
  process.exit(1)
}
