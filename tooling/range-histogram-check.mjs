import { withShowcaseE2E } from "./showcase-browser.mjs"

const failures = []
const cpuRate = Math.max(1, Number(process.env.CHECK_CPU_THROTTLE ?? 1))
const captures = process.env.RANGE_HISTOGRAM_CAPTURES

function check(label, ok, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${detail ? `: ${detail}` : ""}`)
  if (!ok) failures.push(label)
}

// Spec: reads once a frame until the value holds, for at most three seconds of the page's own time.
async function eventually(harness, read, expected) {
  const until = Date.now() + 3000 * cpuRate
  let value = await read()
  while (value !== expected && Date.now() < until) {
    // oxlint-disable-next-line no-await-in-loop -- reads until it holds
    await harness.nextFrame()
    // oxlint-disable-next-line no-await-in-loop -- reads until it holds
    value = await read()
  }
  return value
}

async function checkValue(harness, label, read, expected) {
  const value = await eventually(harness, read, expected)
  check(label, value === expected, value === expected ? "" : `${String(value)}, not ${String(expected)}`)
}

async function open(page, harness, query = "") {
  await page.goto(`${new URL(page.url()).origin}/?demo=range-histogram-check&${query}`)
  await page.locator("[data-slot=range-histogram-demo-orders]").waitFor()
  await harness.settleAnimations()
}

const orders = (page) => page.getByRole("group", { name: "Order total", exact: true })
const applied = (page) => () => page.locator("[data-slot=range-histogram-demo-applied]").textContent()
const thumb = (group, index) => group.locator("[data-slot=slider-thumb]").nth(index)

async function capture(page, name) {
  if (captures) await page.screenshot({ path: `${captures}/${name}.png` })
}

async function dragBy(page, handle, distance, steps) {
  const box = await handle.boundingBox()
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  for (let step = 1; step <= steps; step++) {
    // oxlint-disable-next-line no-await-in-loop -- a drag moves in order
    await page.mouse.move(x + (distance * step) / steps, y)
  }
  return () => page.mouse.up()
}

async function checkDrag({ page, harness }) {
  await open(page, harness)
  const group = orders(page)
  const before = await applied(page)()
  const release = await dragBy(page, thumb(group, 0), 160, 12)
  const live = await group.locator("[data-slot=range-histogram-header] span").last().textContent()
  check("a drag shows the count as it moves", live !== "2,400 results", live ?? "")
  check("but filters nothing until it's let go", (await applied(page)()) === before)
  await release()
  await checkValue(harness, "letting go filters", async () => (await applied(page)()) !== before, true)
  const minimum = await page.getByRole("textbox", { name: "Minimum" }).first().inputValue()
  check("the number box follows the thumb", minimum !== "", minimum)
  const lit = await group.evaluate(
    (element) => getComputedStyle(element.querySelector("[data-slot=range-histogram-chart] > div:last-child")).clipPath,
  )
  check("only the range is lit", lit.startsWith("inset(") && !lit.includes("inset(0px 0px 0px 0px)"), lit)
  await capture(page, "dragged")
}

async function checkKeysAndTyping({ page, harness }) {
  await open(page, harness)
  const group = orders(page)
  const status = group.locator("output")
  await thumb(group, 1).locator("input").focus()
  await page.keyboard.press("PageDown")
  await checkValue(
    harness,
    "a key commits once it comes up, and the range and its count are read",
    async () => ((await status.textContent()) ?? "").endsWith("results") && (await status.textContent()).includes("–"),
    true,
  )
  const minimum = page.getByRole("textbox", { name: "Minimum" }).first()
  await minimum.fill("500")
  await minimum.press("Enter")
  await checkValue(
    harness,
    "a typed end commits on Enter",
    async () => (await thumb(group, 0).locator("input").getAttribute("aria-valuetext")) === "€500",
    true,
  )
}

async function checkOtherFilters({ page, harness }) {
  await open(page, harness)
  const group = orders(page)
  const count = () => group.locator("[data-slot=range-histogram-header] span").last().textContent()
  const all = await count()
  await page.getByRole("radio", { name: "Refunded" }).click()
  await checkValue(
    harness,
    "another filter dims the bars while the counts load",
    () => group.getAttribute("aria-busy"),
    "true",
  )
  await checkValue(harness, "and the counts follow it", async () => (await count()) !== all, true)
  check("then the bars are back", (await group.getAttribute("aria-busy")) === null)
}

const threadTime = async (cdp) => {
  const { metrics } = await cdp.send("Performance.getMetrics")
  return (metrics.find((entry) => entry.name === "ThreadTime")?.value ?? 0) * 1000
}

// Perf: the main thread's own CPU time from each move to its paint. The clock between frames also counts what the machine
// gives to others: on a shared runner without a GPU it read 50 ms a frame for the same work.
async function workPerMove(page, handle, distance, steps) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send("Performance.enable")
  const box = await handle.boundingBox()
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  const work = []
  for (let step = 1; step <= steps; step++) {
    /* oxlint-disable no-await-in-loop -- a drag moves in order, one frame a move */
    const before = await threadTime(cdp)
    await page.mouse.move(x + (distance * step) / steps, y)
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => setTimeout(done))))
    work.push((await threadTime(cdp)) - before)
    /* oxlint-enable no-await-in-loop */
  }
  await page.mouse.up()
  await cdp.detach()
  return work.toSorted((a, b) => a - b)
}

async function checkDense({ page, harness }) {
  await open(page, harness)
  const group = page.getByRole("group", { name: "Total, 200 buckets" })
  await group.scrollIntoViewIfNeeded()
  const bars = await group.locator("[data-slot=range-histogram-bar]").count()
  check("200 buckets draw 200 bars a layer", bars === 400, String(bars))
  await page.evaluate(() => {
    let changed = 0
    const observer = new MutationObserver((records) => {
      for (const record of records) if (record.target.dataset?.slot === "range-histogram-bar") changed++
    })
    observer.observe(document, { subtree: true, attributes: true })
    window.rangeHistogramBarMutations = () => {
      observer.disconnect()
      return changed
    }
  })
  const work = await workPerMove(page, thumb(group, 0), 240, 60)
  const p95 = work[Math.floor(work.length * 0.95)] ?? 0
  const longest = work.at(-1) ?? 0
  const frame = 1000 / 60
  check(
    `a drag over 200 buckets fits a move's work in a frame at 60 fps (p95 ≤ ${frame.toFixed(1)} ms of CPU)`,
    p95 > 0 && p95 <= frame,
    `${String(work.length)} moves, p95 ${p95.toFixed(1)} ms`,
  )
  check("and no move works past 50 ms", longest <= 50, `longest ${longest.toFixed(1)} ms`)
  const touched = await page.evaluate(() => window.rangeHistogramBarMutations())
  check("a drag never touches a bar, only the clip", touched === 0, String(touched))
}

async function checkRightToLeft({ page, harness }) {
  await open(page, harness, "dir=rtl&locale=ar")
  const group = orders(page)
  const [low, high] = await Promise.all([thumb(group, 0).boundingBox(), thumb(group, 1).boundingBox()])
  check("right to left: the lowest value is on the right", low.x > high.x)
  const release = await dragBy(page, thumb(group, 0), -160, 8)
  await release()
  const box = await group.locator("[data-slot=range-histogram-chart]").boundingBox()
  const lit = await page.evaluate(
    ([x, y]) => {
      const litBar = "[data-slot=range-histogram-chart] > div:last-child [data-slot=range-histogram-bar]"
      return document.elementsFromPoint(x, y).some((element) => element.matches(litBar))
    },
    [box.x + box.width - 4, box.y + box.height - 2],
  )
  check("right to left: the lowest bars, past the thumb on the right, are no longer lit", !lit)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  check("right to left: nothing spills", overflow <= 0, `${String(overflow)}px over`)
  await capture(page, "rtl")
}

async function checkPreferences({ page, harness }) {
  await page.emulateMedia({ reducedMotion: "reduce", forcedColors: "active" })
  await open(page, harness)
  const colours = await orders(page).evaluate((element) => {
    const [rest, lit] = element.querySelectorAll("[data-slot=range-histogram-chart] > div")
    return [
      ...[rest, lit].map(
        (layer) => getComputedStyle(layer.querySelector("[data-slot=range-histogram-bar]")).backgroundColor,
      ),
      getComputedStyle(element).backgroundColor,
    ]
  })
  check(
    "forced colours: both layers of bars keep a colour of their own",
    colours[0] !== colours[1],
    colours.join(" / "),
  )
  const moving = await page.evaluate(
    () => document.getAnimations().filter((animation) => animation.playState === "running").length,
  )
  check("reduced motion: nothing animates", moving === 0, `${String(moving)} running`)
  await page.emulateMedia({ reducedMotion: null, forcedColors: null })
}

async function checkPhone({ page, harness }) {
  await open(page, harness)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  check("phone: nothing is wider than the screen", overflow <= 0, `${String(overflow)}px over`)
  const sizes = await thumb(orders(page), 0).evaluate((element) => {
    const area = getComputedStyle(element, "::before")
    return [Number.parseFloat(area.width), Number.parseFloat(area.height)]
  })
  check(
    "phone: a thumb is a finger wide",
    sizes.every((size) => size >= 44),
    sizes.join(" × "),
  )
  const before = await applied(page)()
  const box = await orders(page).locator("[data-slot=range-histogram-chart]").boundingBox()
  await page.touchscreen.tap(box.x + box.width * 0.4, box.y + box.height / 2)
  await checkValue(
    harness,
    "phone: a tap on the bars moves the nearest thumb there",
    async () => (await applied(page)()) !== before,
    true,
  )
  checkTicksApart("phone: the scale's labels never touch", await visibleTicks(page))
  await capture(page, "phone")
}

const visibleTicks = (page) =>
  page.locator("[data-slot=range-histogram-tick]").evaluateAll((ticks) => {
    const axes = [...document.querySelectorAll("[data-slot=range-histogram-axis]")]
    return ticks
      .filter((tick) => tick.checkVisibility())
      .map((tick) => {
        const box = tick.getBoundingClientRect()
        return { chart: axes.indexOf(tick.parentElement), text: tick.textContent, left: box.left, right: box.right }
      })
  })

function checkTicksApart(label, ticks) {
  const crowded = ticks
    .toSorted((a, b) => a.left - b.left)
    .filter((tick, at, sorted) => {
      const next = sorted[at + 1]
      return next?.chart === tick.chart && next.left - tick.right < 4
    })
  check(label, crowded.length === 0, crowded.map((tick) => tick.text).join(", "))
}

async function checkScale({ page, harness }) {
  await open(page, harness)
  const ticks = await orders(page).locator("[data-slot=range-histogram-tick]").allTextContents()
  check("the scale ends where the tail bucket does", ticks[1]?.endsWith("48,000") === true, ticks.join(" | "))
  checkTicksApart("the scale's labels never touch", await visibleTicks(page))
  const ends = page.locator("[data-case=uneven] [data-slot=range-histogram-ends]")
  check("without number boxes, the ends are written by the label", (await ends.textContent()) === "0 – 1,000")
  const low = thumb(page.getByRole("group", { name: "Delivery time (days)" }), 0).locator("input")
  await low.focus()
  await page.keyboard.press("PageUp")
  await checkValue(harness, "and they follow the range", () => ends.textContent(), "10 – 1,000")
  check(
    "with number boxes, they aren't written twice",
    (await orders(page).locator("[data-slot=range-histogram-ends]").count()) === 0,
  )
}

async function heldRange(page, density) {
  let release
  const held = new Promise((done) => {
    release = done
  })
  let asked = false
  const pattern = /filter-field-range-control/
  await page.route(pattern, async (route) => {
    asked = true
    await held
    await route.continue()
  })
  await page.goto(`${new URL(page.url()).origin}/?demo=range-histogram-check`)
  await page.locator("[data-slot=range-histogram-demo-orders]").waitFor()
  await page.evaluate((compact) => {
    if (compact) document.documentElement.dataset.density = "compact"
  }, density === "compact")
  const shell = page.locator("[data-case=filter-field] [data-slot=range-histogram-loading]")
  await shell.waitFor()
  const before = await shell.boundingBox()
  const focused = orders(page).locator("[data-slot=slider-thumb] input").first()
  await focused.focus()
  release?.()
  const field = page.getByRole("group", { name: "Order total, as a filter field" })
  await field.waitFor()
  const after = await field.boundingBox()
  await page.unroute(pattern)
  check(`${density}: the field asks for the range's module only when it has a distribution`, asked)
  check(
    `${density}: the frame a field shows while it loads is as tall as the range`,
    Math.abs(before.height - after.height) < 0.5 && Math.abs(before.y - after.y) < 0.5,
    `${before.height.toFixed(1)} then ${after.height.toFixed(1)} px`,
  )
  check(
    `${density}: and focus stays where it was`,
    await focused.evaluate((element) => element === document.activeElement),
  )
}

async function checkLazyField({ page }) {
  await heldRange(page, "default")
  await heldRange(page, "compact")
}

await withShowcaseE2E(
  async ({ e2e }) => {
    await e2e.assertFlows([
      { id: "drag", run: checkDrag },
      { id: "keys-and-typing", run: checkKeysAndTyping },
      { id: "other-filters", run: checkOtherFilters },
      { id: "dense", run: checkDense },
      { id: "right-to-left", run: checkRightToLeft },
      { id: "preferences", run: checkPreferences },
      { id: "phone", profile: "phone", run: checkPhone },
      { id: "scale", run: checkScale },
      { id: "lazy-field", run: checkLazyField },
    ])
  },
  {
    route: "/?demo=blank",
    requireHarness: false,
    // Spec: each flow loads its own demo, which drops the frozen styles.
    freezeFlowAnimations: false,
    lanes: 4,
    viewport: { width: 1440, height: 1000 },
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
  console.error(`\n${String(failures.length)} range histogram checks failed`)
  process.exitCode = 1
}
