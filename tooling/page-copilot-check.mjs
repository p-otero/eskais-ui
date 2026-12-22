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

function sameBox(a, b, slack = 8) {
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

const raise = "Raise seating by 5% and pause what's sold out"
const alma = "Set the Alma armchair to €150 and its discount to 10%"

async function openDemo(page, harness) {
  const demo = new URL("/?demo=page-copilot#/", page.url()).href
  // Spec: a tab a flow left on the demo would only follow the hash, so it loads again.
  if (page.url() === demo) await page.reload()
  else await page.goto(demo)
  await page.getByRole("row", { name: /Nordic chair/ }).waitFor()
  await page.locator("[data-page-assistant]").first().waitFor({ state: "attached" })
  await harness.settleAnimations()
}

const copilotOf = (page) => page.locator("[data-page-assistant]")
const tagsOf = (page) => page.locator('[data-slot="page-copilot-tag"]')
const ringsOf = (page) => page.locator('[data-slot="control-mark"]')
const priceOf = (page, row) => page.getByRole("row", { name: new RegExp(row) }).getByRole("group", { name: /Price/ })

async function propose(page, request) {
  const ui = copilotOf(page)
  await ui.getByRole("button", { name: request, exact: true }).click()
  await ui
    .getByRole("button", { name: /^Apply( \d+ steps?)?$/ })
    .filter({ visible: true })
    .first()
    .waitFor({ timeout: 10_000 * cpuRate })
}

async function proposeApplyUndo({ page, harness }) {
  await openDemo(page, harness)
  const ui = copilotOf(page)
  await propose(page, raise)
  await harness.settleAnimations({ fonts: false })
  check("plan: one tag a proposed step", (await tagsOf(page).count()) === 5, String(await tagsOf(page).count()))
  const chair = priceOf(page, "Nordic chair")
  const ringOnChair = await until(harness, async () => {
    const box = await chair.boundingBox()
    for (const ring of await ringsOf(page).all()) if (sameBox(await ring.boundingBox(), box)) return true
    return false
  })
  check("plan: a ring sits on the proposed control", ringOnChair)
  const tag = tagsOf(page).filter({ hasText: "€93.45" })
  check("plan: the tag says the new value as its control shows one", (await tag.count()) === 1)
  const tagBox = await tag.boundingBox()
  const chairBox = await chair.boundingBox()
  check(
    "plan: the tag sits beside its control without covering it",
    tagBox !== null &&
      !overlaps(tagBox, chairBox) &&
      Math.abs(tagBox.y + tagBox.height / 2 - (chairBox.y + chairBox.height / 2)) < 8,
  )
  const described = page.locator('[aria-description="Proposal: Price → €93.45, in Nordic chair"]')
  check("plan: the control describes the proposal to a screen reader", (await described.count()) === 1)
  check("plan: nothing changed before applying", (await chair.innerText()).includes("€89.00"))

  await ui.getByRole("button", { name: "Remove Price → €67.20, in High stool" }).click()
  await ui.getByRole("button", { name: "Apply 4 steps" }).click()
  const done = await until(
    harness,
    () => ui.innerText(),
    (text) => /All done/.test(text),
  )
  check("run: the approved steps run", /All done/.test(done), done.slice(0, 160))
  check("run: the new price is on the page", (await chair.innerText()).includes("€93.45"))
  check("run: a removed step doesn't run", (await priceOf(page, "High stool").innerText()).includes("€64.00"))
  check("run: no tag stays once the plan ran", (await tagsOf(page).count()) === 0)
  check("run: the control's description goes", (await described.count()) === 0)

  await ui.getByRole("button", { name: "Undo mine" }).click()
  const undone = await until(
    harness,
    () => chair.innerText(),
    (text) => text.includes("€89.00"),
  )
  check("undo: the price is back", undone.includes("€89.00"), undone)
}

async function invalidStep({ page, harness }) {
  await openDemo(page, harness)
  const ui = copilotOf(page)
  await propose(page, alma)
  const text = await ui.innerText()
  check("invalid: a step for a control that isn't there says why", /no such control/.test(text), text.slice(0, 300))
  check(
    "invalid: it doesn't count towards the run",
    (await ui.getByRole("button", { name: "Apply 1 step" }).count()) === 1,
  )
}

async function cancelHalfWay({ page, harness }) {
  await openDemo(page, harness)
  const ui = copilotOf(page)
  // Spec: the demo's model streams on timers, so a paused clock holds the proposal half way for Cancel to stop it.
  await page.clock.install()
  await page.clock.pauseAt(Date.now() + 1000)
  await ui.getByRole("textbox").fill(raise)
  await ui.getByRole("button", { name: "Propose", exact: true }).click()
  await page.clock.runFor(500)
  await tagsOf(page).first().waitFor()
  await ui.getByRole("button", { name: "Cancel", exact: true }).click()
  await page.clock.resume()
  const back = await until(
    harness,
    () => ui.getByRole("textbox").count(),
    (count) => count === 1,
  )
  check("cancel: it goes back to the request", back === 1)
  check(
    "cancel: the marks go",
    (await until(
      harness,
      () => tagsOf(page).count(),
      (count) => count === 0,
    )) === 0,
  )
  check("cancel: the request stays to edit", (await ui.getByRole("textbox").inputValue()) === raise)
}

async function onPhone({ page, harness }) {
  await openDemo(page, harness)
  const ui = copilotOf(page)
  await ui.getByRole("button", { name: "Unfold", exact: true }).click()
  await propose(page, raise)
  await harness.settleAnimations({ fonts: false })
  const small = await page.locator("[data-page-assistant] button").evaluateAll((buttons) =>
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
  const panel = await page.locator('[data-slot="page-assistant-panel"]').boundingBox()
  const chair = await priceOf(page, "Nordic chair").boundingBox()
  check("phone: the folded plan leaves the first proposal in view", !overlaps(panel, chair))
  await ui.getByRole("button", { name: "Apply", exact: true }).click()
  const done = await until(
    harness,
    () => priceOf(page, "Nordic chair").innerText(),
    (text) => text.includes("€93.45"),
  )
  check("phone: Apply in the strip runs the plan", done.includes("€93.45"), done)
}

async function inRightToLeft({ page, harness }) {
  await openDemo(page, harness)
  await page.evaluate(() => document.documentElement.setAttribute("dir", "rtl"))
  await propose(page, raise)
  const chair = await priceOf(page, "Nordic chair").boundingBox()
  const tag = await until(
    harness,
    () => tagsOf(page).filter({ hasText: "93.45" }).boundingBox(),
    (box) => box !== null && box.x + box.width <= chair.x + 1,
  )
  check(
    "right to left: the tag sits on the control's inline end, its left",
    tag !== null && tag.x + tag.width <= chair.x + 1,
  )
}

async function inForcedColours({ page, harness }) {
  await page.emulateMedia({ forcedColors: "active", reducedMotion: "reduce" })
  try {
    await openDemo(page, harness)
    await propose(page, raise)
    const tag = tagsOf(page).first()
    await tag.waitFor()
    const look = await tag.evaluate((element) => {
      const style = getComputedStyle(element)
      return { border: style.borderTopStyle, width: style.borderTopWidth, transition: style.transitionDuration }
    })
    check(
      "forced colours: the tag keeps its edge",
      look.border !== "none" && look.width !== "0px",
      JSON.stringify(look),
    )
    const ring = await ringsOf(page)
      .first()
      .evaluate((element) => getComputedStyle(element).outlineStyle)
    check("forced colours: the ring is still drawn", ring !== "none", ring)
    check(
      "reduced motion: the tag doesn't slide in",
      look.transition.split(",").every((duration) => Number.parseFloat(duration) <= 0.01),
      look.transition,
    )
  } finally {
    await page.emulateMedia({ forcedColors: "none", reducedMotion: "no-preference" })
  }
}

await withShowcaseE2E(
  async ({ e2e }) => {
    await e2e.assertFlows([
      { id: "apply-undo", run: proposeApplyUndo },
      { id: "invalid", run: invalidStep },
      // Spec: a fake clock stays on its tab through every load after it, so the flow that installs one has its own.
      { id: "cancel", profile: "clock", run: cancelHalfWay },
      { id: "phone", profile: "phone", run: onPhone },
      { id: "right-to-left", run: inRightToLeft },
      { id: "forced-colours", run: inForcedColours },
    ])
  },
  {
    route: "/?demo=blank",
    requireHarness: false,
    // Spec: each flow loads the demo again, which drops the frozen styles, and the rings glide on their own.
    freezeFlowAnimations: false,
    lanes: 4,
    viewport: { width: 1440, height: 900 },
    profiles: {
      clock: { viewport: { width: 1440, height: 900 } },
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
