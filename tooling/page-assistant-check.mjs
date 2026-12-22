/* oxlint-disable no-await-in-loop -- each step drives the page in order */
import { withShowcaseE2E } from "./showcase-browser.mjs"

const failures = []

function check(label, ok, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${!ok && detail ? `: ${detail}` : ""}`)
  if (!ok) failures.push(label)
}

const cpuRate = Math.max(1, Number(process.env.CHECK_CPU_THROTTLE ?? 1))

// Spec: reads once a frame until the condition holds, for at most five seconds of the page's own time, and returns the
// last reading so a check that still fails can say what it saw.
async function until(harness, read, holds = Boolean) {
  const deadline = Date.now() + 5000 * cpuRate
  let value = await read()
  while (!holds(value) && Date.now() < deadline) {
    await harness.nextFrame()
    value = await read()
  }
  return value
}

const settled = (harness) => harness.settleAnimations({ fonts: false })

function sameBox(a, b, slack = 6) {
  return (
    a !== null &&
    b !== null &&
    Math.abs(a.x - b.x) <= slack &&
    Math.abs(a.y - b.y) <= slack &&
    Math.abs(a.width - b.width) <= 2 * slack &&
    Math.abs(a.height - b.height) <= 2 * slack
  )
}

function overlaps(a, b) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

async function openDemo(page, harness, demo) {
  await page.goto(`${new URL(page.url()).origin}/?demo=${demo}#/`)
  await page.getByText("Nordic chair").first().waitFor()
  await page.locator("[data-page-assistant]").first().waitFor({ state: "attached" })
  await harness.settleAnimations()
}

const ringOn = async (page, control, slack) =>
  sameBox(await ringOf(page).boundingBox(), await control.boundingBox(), slack)

const panelOf = (page) => page.locator('[data-slot="page-assistant-panel"]')
const ringOf = (page) => page.locator('[data-slot="control-mark"]').first()

async function recordAndRun({ page, harness }) {
  await openDemo(page, harness, "process-recorder")
  const panel = panelOf(page)
  const button = (name) => panel.getByRole("button", { name, exact: typeof name === "string" })
  await button("Record a process").click()
  const row = page.getByRole("row", { name: /Nordic chair/ })
  const price = row.getByText("€89.00")
  await price.click()
  await page.waitForFunction(() => document.activeElement instanceof HTMLInputElement)
  await page.keyboard.press("Control+a")
  await page.keyboard.type("95")
  await page.keyboard.press("Enter")
  const control = row.getByRole("group", { name: /Price/ })
  await ringOf(page).waitFor()
  check("recorder: the heard ring sits on the control it heard", await until(harness, () => ringOn(page, control, 10)))

  await button("Finish").filter({ visible: true }).first().click()
  await button(/^Change Price/).waitFor()
  check("recorder: the review lists the step", (await button(/^Change Price/).count()) === 1)
  await button(/^Change Price/).click()
  await panel.getByText("Ask each time").click()
  await button(/^Change Price/).click()
  await button("Save process").click()
  await button(/^Run /).first().click()
  for (const name of ["Floor lamp", "High stool"]) await panel.getByText(name, { exact: true }).click()
  await panel.getByRole("textbox", { name: "Price for Floor lamp" }).fill("10")
  await panel.getByRole("textbox", { name: "Price for High stool" }).fill("66")
  await button(/Run on 2 rows/).click()
  await button("Skip this row").waitFor({ timeout: 30_000 })
  check(
    "recorder: a value the app refuses stops the run with its reason",
    /can't go under the cost/.test(await panel.innerText()),
  )
  await button("Skip this row").click()
  await button("Done").waitFor({ timeout: 30_000 })
  const stool = page.getByRole("row", { name: /High stool/ })
  check("recorder: the run wrote the next row's value", (await stool.getByText("€66.00").count()) === 1)
  await button("Undo").click()
  await panel.getByRole("list", { name: "What was undone" }).waitFor()
  check("recorder: undo put the value back", (await stool.getByText("€66.00").count()) === 0)
  await button("Done").click()
}

async function guide({ page, harness }) {
  await openDemo(page, harness, "page-guide")
  const ui = page.locator("[data-page-assistant]")
  const button = (name) => ui.getByRole("button", { name, exact: true })
  await button("Follow the guide Create an offer").click()
  const card = page.locator('[data-slot="page-guide-card"]')
  const target = page.getByRole("button", { name: "New offer" })
  await card.waitFor()
  await ringOf(page).waitFor()
  await settled(harness)
  const cardBox = await card.boundingBox()
  const targetBox = await target.boundingBox()
  check("guide: the card sits beside its control without covering it", !overlaps(cardBox, targetBox))
  check("guide: the ring is on the control", await until(harness, () => ringOn(page, target, 8)))

  const box = await target.boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height + 40)
  await page.mouse.wheel(0, 120)
  const moved = await until(
    harness,
    () => target.boundingBox(),
    (now) => Math.abs(now.y - box.y) > 20,
  )
  check(
    "guide: the page scrolls under the guide",
    Math.abs(moved.y - box.y) > 20,
    `${String(box.y)} to ${String(moved.y)}`,
  )
  check("guide: the ring follows its control as the page scrolls", await until(harness, () => ringOn(page, target, 8)))

  await target.click()
  const dialog = page.getByRole("dialog", { name: "New offer" })
  await dialog.waitFor()
  const name = dialog.getByRole("textbox", { name: "Name" })
  check("guide: it moves on with the person into the dialog", await until(harness, () => ringOn(page, name, 8)))
  await button("Do it for me").click()
  const written = await until(
    harness,
    () => name.inputValue(),
    (value) => value === "January sale",
  )
  check("guide: Do it for me writes the example", written === "January sale", written)

  // Spec: the example the guide wrote makes the form unsaved, so closing it asks first.
  await page.keyboard.press("Escape")
  await page.getByRole("button", { name: /Discard/ }).click()
  await dialog.waitFor({ state: "detached" })
  const said = await until(
    harness,
    () => ui.innerText(),
    (text) => /closed before this was done/.test(text),
  )
  check(
    "guide: with its dialog closed, it says where the control went",
    /closed before this was done/.test(said),
    said.slice(0, 160),
  )
  await button("Leave the guide").click()

  await button("Follow the guide Connect the warehouse").click()
  await button("Do it for me").click()
  const inTab = await until(
    harness,
    () => ui.innerText(),
    (text) => /inside “Warehouse”/.test(text),
  )
  check("guide: a control in a closed tab says what to open", /inside “Warehouse”/.test(inTab), inTab.slice(0, 200))
  await page.evaluate(() => history.pushState(null, "", "?demo=page-guide#/"))
  const away = await until(
    harness,
    () => ui.innerText(),
    (text) => /Shop settings, another screen/.test(text),
  )
  check(
    "guide: a step on another screen says which one",
    /Shop settings, another screen/.test(away),
    away.slice(0, 200),
  )
  await button("Leave the guide").click()
}

async function onPhone({ page, harness }) {
  await openDemo(page, harness, "page-guide")
  const ui = page.locator("[data-page-assistant]")
  await ui.getByRole("button", { name: "Unfold", exact: true }).click()
  await ui.getByRole("button", { name: "Follow the guide Create an offer", exact: true }).click()
  const card = page.locator('[data-slot="page-guide-card"]')
  const target = page.getByRole("button", { name: "New offer" })
  await card.waitFor()
  await settled(harness)
  check(
    "phone: the guide's card never covers its control",
    !overlaps(await card.boundingBox(), await target.boundingBox()),
  )
  const small = await ui.getByRole("button").evaluateAll((buttons) =>
    buttons
      .filter((button) => button.checkVisibility())
      .filter((button) => {
        const box = button.getBoundingClientRect()
        const before = getComputedStyle(button, "::before")
        const reach = Math.max(box.height, Number.parseFloat(before.height) || 0)
        return reach < 43.5
      })
      .map((button) => button.getAttribute("aria-label") ?? button.textContent),
  )
  check("phone: every button reaches 44px", small.length === 0, small.join(", "))
}

async function inRightToLeft({ page, harness }) {
  await openDemo(page, harness, "page-guide")
  await page.evaluate(() => document.documentElement.setAttribute("dir", "rtl"))
  const panel = await until(
    harness,
    () => panelOf(page).boundingBox(),
    (box) => box !== null && box.x < 100,
  )
  check("right to left: the panel goes to the inline end, on the left", panel !== null && panel.x < 100)
}

async function inForcedColours({ page, harness }) {
  await page.emulateMedia({ forcedColors: "active", reducedMotion: "reduce" })
  try {
    await forcedColours(page, harness)
  } finally {
    await page.emulateMedia({ forcedColors: "none", reducedMotion: "no-preference" })
  }
}

async function forcedColours(page, harness) {
  await openDemo(page, harness, "page-guide")
  const ui = page.locator("[data-page-assistant]")
  await ui.getByRole("button", { name: "Follow the guide Create an offer", exact: true }).click()
  await ringOf(page).waitFor()
  const ring = await ringOf(page).evaluate((element) => {
    const style = getComputedStyle(element)
    return { outline: style.outlineStyle, width: style.outlineWidth, transition: style.transitionDuration }
  })
  check(
    "forced colours: the ring is still drawn",
    ring.outline !== "none" && ring.width !== "0px",
    JSON.stringify(ring),
  )
  check(
    "reduced motion: the ring doesn't glide",
    ring.transition.split(",").every((duration) => Number.parseFloat(duration) <= 0.01),
    ring.transition,
  )
}

await withShowcaseE2E(
  async ({ e2e }) => {
    await e2e.assertFlows([
      { id: "recorder", run: recordAndRun },
      { id: "guide", run: guide },
      { id: "phone", profile: "phone", run: onPhone },
      { id: "right-to-left", run: inRightToLeft },
      { id: "forced-colours", run: inForcedColours },
    ])
  },
  {
    route: "/?demo=blank",
    requireHarness: false,
    // Spec: each flow loads its own demo, which drops the frozen styles, and the rings glide on their own.
    freezeFlowAnimations: false,
    lanes: 4,
    profiles: {
      phone: {
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
        contextOptions: { hasTouch: true, isMobile: true },
      },
    },
  },
)

if (failures.length > 0) {
  console.error(`\n${String(failures.length)} failed`)
  process.exit(1)
}
