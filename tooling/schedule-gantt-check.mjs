import { withShowcaseE2E } from "./showcase-browser.mjs"

const failures = []

function check(label, ok, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${detail ? `: ${detail}` : ""}`)
  if (!ok) failures.push(label)
}

function readFocusedBar() {
  const bar = document.activeElement
  if (!bar?.matches("[data-slot=schedule-gantt-bar]")) return { name: bar?.tagName ?? "nothing", shown: false }
  const chart = bar.closest("[data-slot=schedule-gantt]")
  const view = chart.querySelector("[data-slot=scroll-area-viewport]").getBoundingClientRect()
  const header = chart.querySelector("[data-slot=schedule-gantt-header]").getBoundingClientRect()
  const resource = bar.closest("[data-resource]").querySelector("[role=rowheader]").getBoundingClientRect()
  const box = bar.getBoundingClientRect()
  const rtl = getComputedStyle(chart).direction === "rtl"
  const [left, right] = rtl ? [view.left, resource.left] : [resource.right, view.right]
  return {
    name: bar.getAttribute("aria-label").split(",")[0],
    shown:
      box.top >= header.bottom - 1 && box.bottom <= view.bottom + 1 && box.left >= left - 1 && box.right <= right + 1,
    rows: chart.querySelectorAll("[data-resource]").length,
  }
}

function twoFrames(page) {
  return page.evaluate(
    () =>
      new Promise((done) => {
        requestAnimationFrame(() => requestAnimationFrame(() => done()))
      }),
  )
}

async function press(page, keys, expected, label) {
  for (const key of keys) {
    // oxlint-disable-next-line no-await-in-loop -- one key at a time
    await page.keyboard.press(key)
  }
  const landed = await page
    .waitForFunction(
      (name) => document.activeElement?.getAttribute("aria-label")?.startsWith(`${name},`) ?? false,
      expected,
      { timeout: 3000 },
    )
    .then(
      () => true,
      () => false,
    )
  await twoFrames(page)
  const focus = await page.evaluate(readFocusedBar)
  check(
    `${label}: focus lands on ${expected}, in full view`,
    landed && focus.shown,
    `${focus.name}, shown ${focus.shown}`,
  )
  return focus
}

async function openCheck(page, origin, direction, query = "") {
  await page.goto(`${origin}/?demo=schedule-gantt-check${query}`)
  await page.evaluate((dir) => {
    document.documentElement.dir = dir
  }, direction)
  await page.locator("[data-task=job-0]").waitFor()
  await page.evaluate(() => document.fonts.ready)
}

async function checkKeys(page, origin, direction) {
  await openCheck(page, origin, direction)
  const [forward, backward] = direction === "rtl" ? ["ArrowLeft", "ArrowRight"] : ["ArrowRight", "ArrowLeft"]
  await page.locator("[data-task=job-0]").focus()
  await press(page, ["PageDown"], "Job 10", `${direction} Page Down`)
  await press(page, ["PageDown", "PageDown"], "Job 31", `${direction} Page Down twice more, over an empty row`)
  await press(page, ["PageUp"], "Job 21", `${direction} Page Up, past an empty row`)
  await press(page, ["Control+End"], "Job 599", `${direction} Ctrl+End`)
  await press(page, ["ArrowUp"], "Job 598", `${direction} Up after the jump`)
  await press(page, ["PageDown"], "Job 599", `${direction} Page Down near the end stops at the last row`)
  const top = await press(page, ["Control+Home"], "Job 0", `${direction} Ctrl+Home`)
  check(`${direction}: only the rows in view render`, top.rows < 60, `${String(top.rows)} rows`)
  await press(page, ["End"], "Extra 0", `${direction} End of the row`)
  await press(page, ["Home"], "Job 0", `${direction} Home of the row`)
  await press(page, [forward], "Extra 0", `${direction} forward`)
  await press(page, [backward], "Job 0", `${direction} backward`)
  await press(
    page,
    Array.from({ length: 14 }, () => "ArrowDown"),
    "Job 16",
    `${direction} 14 rows down`,
  )

  await page.locator("[data-slot=schedule-gantt] [data-slot=scroll-area-viewport]").evaluate((viewport) => {
    viewport.scrollTop = viewport.scrollHeight / 2
  })
  await twoFrames(page)
  await press(page, ["ArrowDown"], "Job 17", `${direction} Down with the focused row scrolled far away`)
  await press(page, ["Alt+ArrowDown"], "Job 17", `${direction} Alt+Down keeps focus on the bar in its new row`)
  const row = await page.evaluate(() => document.activeElement.closest("[data-resource]").dataset.resource)
  check(`${direction} Alt+Down moved it a row`, row === "crew-18", row)
}

async function checkTooltip(page, origin) {
  await openCheck(page, origin, "ltr")
  const bar = page.locator("[data-task=job-1]")
  const tip = page.getByRole("tooltip")
  const read = async (when, days) => {
    await page
      .waitForFunction(
        (expected) => document.querySelector('[role="tooltip"]')?.innerText?.includes(expected) ?? false,
        days,
        { timeout: 2000 },
      )
      .catch(() => {})
    await twoFrames(page)
    const text = (await tip.innerText()).replace("\n", " · ")
    const [bubble, box] = [await tip.boundingBox(), await bar.boundingBox()]
    const off = Math.round(bubble.x + bubble.width / 2 - box.x - box.width / 2)
    check(`the tooltip reads the bar's days ${when}`, text.includes(days), text)
    check(`and stays centred on it ${when}`, Math.abs(off) <= 2, `${String(off)}px off`)
  }
  const box = await bar.boundingBox()
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
  await page.mouse.move(x, y)
  await tip.waitFor()
  await read("at rest", "Dec 8 – 11")
  await page.mouse.down()
  await page.mouse.move(x + 88, y, { steps: 6 })
  await read("while it's dragged", "Dec 10 – 13")
  await page.mouse.up()
  await read("after the drop", "Dec 10 – 13")
}

async function checkDrag(page, origin) {
  await openCheck(page, origin, "ltr")
  const resourceOf = (task) =>
    page.locator(`[data-task=${task}]`).evaluate((bar) => bar.closest("[data-resource]").dataset.resource)
  const bar = await page.locator("[data-task=job-1]").boundingBox()
  const x = bar.x + bar.width / 2
  await page.mouse.move(x, bar.y + bar.height / 2)
  await page.mouse.down()
  await page.mouse.move(x + 20, bar.y + bar.height / 2 + 10, { steps: 4 })
  // Spec: a row a dragged bar passes over grows a lane where it overlaps, so the rows below move: aim again.
  let target = await page.locator("[data-index='2']").boundingBox()
  await page.mouse.move(x + 88, target.y + target.height / 2, { steps: 4 })
  target = await page.locator("[data-index='3']").boundingBox()
  await page.mouse.move(x + 88, target.y + target.height / 2, { steps: 4 })
  await twoFrames(page)
  target = await page.locator("[data-index='3']").boundingBox()
  check("a drag shows the bar in the row under the pointer", (await resourceOf("job-1")) === "crew-3")
  await page.mouse.move(x + 44, target.y + target.height / 2, { steps: 4 })
  await page.mouse.up()
  await page
    .waitForFunction(() => document.querySelectorAll("[data-dragging]").length === 0, undefined, { timeout: 2000 })
    .catch(() => {})
  await twoFrames(page)
  const label = await page.locator("[data-task=job-1]").getAttribute("aria-label")
  check("dropped, it keeps the row and the day", label === "Job 1, Crew 3, Dec 9 to Dec 12", label)
  check("and nothing is left dragging", (await page.locator("[data-dragging]").count()) === 0)

  const moved = await page.locator("[data-task=job-1]").boundingBox()
  await page.mouse.move(moved.x + 30, moved.y + 10)
  await page.mouse.down()
  await page.mouse.move(moved.x + 160, moved.y + 10, { steps: 6 })
  await page.keyboard.press("Escape")
  await page.mouse.up()
  await page
    .waitForFunction(() => document.querySelectorAll("[data-dragging]").length === 0, undefined, { timeout: 2000 })
    .catch(() => {})
  await twoFrames(page)
  const kept = await page.locator("[data-task=job-1]").getAttribute("aria-label")
  check("Escape gives a drag up", kept === label, kept)
}

async function checkLayout(page, origin) {
  await openCheck(page, origin, "ltr")
  await page.locator("[data-task=job-0]").hover()
  const layout = await page.evaluate(() => {
    // oxlint-disable-next-line unicorn/consistent-function-scoping -- `evaluate` sends this function's source to the page
    const box = (selector) => document.querySelector(selector).getBoundingClientRect()
    const lanes = [...document.querySelectorAll("[data-index='0'] [data-task]")].map((bar) =>
      bar.getBoundingClientRect(),
    )
    return {
      viewport: box("[data-slot=schedule-gantt] [data-slot=scroll-area-viewport]").bottom,
      scrollbar: box("[data-slot=scroll-area-scrollbar][data-orientation=horizontal]").top,
      laneGap: lanes[1].top - lanes[0].bottom,
      today: box("[data-slot=schedule-gantt-today]").height,
      rows: box("[data-slot=schedule-gantt-grid]").height,
    }
  })
  check("the horizontal scrollbar sits below the rows", layout.scrollbar >= layout.viewport - 0.5)
  check("overlapping bars leave a gap between lanes", layout.laneGap >= 4, `${layout.laneGap.toFixed(1)}px`)
  check("the today line runs unbroken over every row", Math.abs(layout.today - layout.rows) < 1)
  await page.getByRole("tooltip").waitFor()
  const tip = await page.getByRole("tooltip").innerText()
  check(
    "hovering a bar shows its title and days",
    tip.includes("Job 0") && tip.includes("Dec 7"),
    tip.replace("\n", " · "),
  )
}

function readToday() {
  const chart = document.querySelector("[data-slot=schedule-gantt]")
  const view = chart.querySelector("[data-slot=scroll-area-viewport]").getBoundingClientRect()
  const resource = chart.querySelector("[role=rowheader]").getBoundingClientRect()
  const line = chart.querySelector("[data-slot=schedule-gantt-today]").getBoundingClientRect().left
  const rtl = getComputedStyle(chart).direction === "rtl"
  return {
    past: rtl ? resource.left - line : line - resource.right,
    ahead: rtl ? line - view.left : view.right - line,
  }
}

async function checkToday(page, origin) {
  await page.setViewportSize({ width: 390, height: 844 })
  for (const direction of ["ltr", "rtl"]) {
    // oxlint-disable-next-line no-await-in-loop -- one direction at a time, in the same page
    await openCheck(page, origin, direction, `&today=2026-12-30&dir=${direction}`)
    // oxlint-disable-next-line no-await-in-loop -- the same
    const { past, ahead } = await page.evaluate(readToday)
    check(
      `${direction}: a phone opens on today, with some of the past before it`,
      past > 20 && ahead > past,
      `${past.toFixed(0)}px before, ${ahead.toFixed(0)}px after`,
    )
  }
}

await withShowcaseE2E(
  async ({ e2e, origin }) => {
    await e2e.assertFlows([
      { id: "keys-ltr", autoReset: false, run: ({ page }) => checkKeys(page, origin, "ltr") },
      { id: "keys-rtl", autoReset: false, run: ({ page }) => checkKeys(page, origin, "rtl") },
      { id: "drag", autoReset: false, run: ({ page }) => checkDrag(page, origin) },
      { id: "tooltip", autoReset: false, run: ({ page }) => checkTooltip(page, origin) },
      { id: "layout", autoReset: false, run: ({ page }) => checkLayout(page, origin) },
      { id: "today", autoReset: false, run: ({ page }) => checkToday(page, origin) },
    ])
  },
  { lanes: 4, route: "/?harness=1&demo=schedule-gantt-check" },
)

if (failures.length > 0) {
  console.error(`\n${String(failures.length)} schedule gantt check(s) failed:\n${failures.join("\n")}`)
  process.exit(1)
}
console.log("\nSchedule gantt checks passed")
