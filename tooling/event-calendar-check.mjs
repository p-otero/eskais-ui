import { createRequire } from "node:module"

import { withShowcaseE2E } from "./showcase-browser.mjs"

const axePath = createRequire(import.meta.url).resolve("axe-core/axe.min.js")

const failures = []
const cpuRate = Math.max(1, Number(process.env.CHECK_CPU_THROTTLE ?? 1))

function check(label, ok, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${detail ? `: ${detail}` : ""}`)
  if (!ok) failures.push(label)
}

const eventsOf = (page) => page.evaluate(() => JSON.parse(document.querySelector("[data-testid=events]").textContent))
const eventOf = async (page, id) => (await eventsOf(page)).find((event) => event.id === id)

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

// Spec: a scroller has stopped once its position holds for five frames, after a fling too.
async function scrollSettles(harness, read) {
  let last = await read()
  let still = 0
  for (let frame = 0; frame < 300 && still < 5; frame += 1) {
    // oxlint-disable-next-line no-await-in-loop -- one frame after another
    await harness.nextFrame()
    // oxlint-disable-next-line no-await-in-loop -- one frame after another
    const now = await read()
    still = now === last ? still + 1 : 0
    last = now
  }
  return last
}

async function checkValue(harness, label, read, expected) {
  const value = await eventually(harness, read, expected)
  check(label, value === expected, value === expected ? "" : `${String(value)}, not ${String(expected)}`)
}

const madridWinterOffsetMs = 3_600_000
const wall = (time) =>
  time?.endsWith("Z") ? new Date(Date.parse(time) + madridWinterOffsetMs).toISOString().slice(0, 16) : time
const startOf = (page, id) => async () => wall((await eventOf(page, id))?.start)
const endOf = (page, id) => async () => wall((await eventOf(page, id))?.end)

async function open(page, harness, query) {
  await page.goto(`${new URL(page.url()).origin}/?demo=event-calendar-check&${query}`)
  await page.locator("[data-slot=event-calendar]").waitFor()
  await harness.settleAnimations()
}

const named = (page, name) => page.locator(`[data-calendar-event][aria-label^="${name},"]`).first()
const focusedName = (page) => page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? "nothing")
const noticeOf = (page) => async () =>
  (await page
    .locator("[data-slot=event-calendar-notice]")
    .textContent({ timeout: 500 })
    .catch(() => "")) ?? ""

async function checkNotice(page, harness, label, text) {
  const read = noticeOf(page)
  const found = await eventually(harness, async () => (await read()).includes(text), true)
  check(label, found, found ? "" : `"${await read()}"`)
}

const measureHours = (page) =>
  page.evaluate(() => {
    const surface = document.querySelector("[data-calendar-surface=hours]")
    const box = surface.getBoundingClientRect()
    return {
      hour: box.height / 24,
      day: box.width / Number(surface.dataset.columns),
      left: box.left,
      top: box.top,
    }
  })

const pointAt = async (page, column, hours) => {
  const at = await measureHours(page)
  return { x: at.left + (column + 0.5) * at.day, y: at.top + hours * at.hour }
}

const middleOf = async (locator) => {
  const box = await locator.boundingBox()
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, box }
}

async function dragBy(page, from, by, { drop = true } = {}) {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + by.x, from.y + by.y, { steps: 8 })
  if (drop) await page.mouse.up()
}

const lifted = (page) =>
  page.evaluate(() => document.querySelectorAll("[data-calendar-layer] > div, [data-lifted]").length)

async function checkWeekDrags({ page, harness }) {
  await open(page, harness, "view=week")
  const { hour, day } = await measureHours(page)

  const retro = await middleOf(named(page, "Retro"))
  await dragBy(page, retro, { x: 0, y: 6 }, { drop: false })
  const before = await page.evaluate(() => globalThis.reactCommits)
  await page.mouse.move(retro.x - day, retro.y + hour, { steps: 12 })
  const commits = (await page.evaluate(() => globalThis.reactCommits)) - before
  check("a drag renders nothing in React", commits === 0, `${String(commits)} commits`)
  await page.mouse.up()
  await checkValue(harness, "a drag moves an event a day and an hour", startOf(page, "retro"), "2026-12-15T18:00")
  check("nothing of the drag stays", (await lifted(page)) === 0)
  await checkNotice(page, harness, "the calendar says where it went", "Retro: Tuesday 15 December, 18:00 to 19:00")
  await page.getByRole("button", { name: "Undo" }).click()
  await checkValue(harness, "Undo puts it back", startOf(page, "retro"), "2026-12-16T17:00")

  const again = await middleOf(named(page, "Retro"))
  await dragBy(page, again, { x: day, y: hour }, { drop: false })
  await page.keyboard.press("Escape")
  await page.mouse.up()
  await harness.settleAnimations({ fonts: false })
  check("Escape puts a dragged event back", (await startOf(page, "retro")()) === "2026-12-16T17:00")
  check("Escape leaves nothing behind", (await lifted(page)) === 0)

  const van = await middleOf(named(page, "Deliveries"))
  await dragBy(page, van, { x: 2 * day, y: 0 }, { drop: false })
  check("a time the app refuses shows while dragging", (await page.locator("[data-refused]").count()) > 0)
  await page.mouse.up()
  await checkNotice(page, harness, "a refused drop says why", "the van is booked until Thursday")
  check("a refused drop changes nothing", (await startOf(page, "deliveries")()) === "2026-12-16T13:00")

  const { box } = await middleOf(named(page, "Retro"))
  await dragBy(page, { x: box.x + box.width / 2, y: box.y + box.height - 3 }, { x: 0, y: hour / 2 })
  await checkValue(harness, "dragging an event's edge changes its length", endOf(page, "retro"), "2026-12-16T18:30")

  await dragBy(page, await middleOf(named(page, "Payroll")), { x: 0, y: hour })
  check("a locked event stays", (await startOf(page, "payroll")()) === "2026-12-16T15:30")
}

async function checkCreating({ page, harness }) {
  await open(page, harness, "view=week")
  const { hour } = await measureHours(page)
  const title = page.getByRole("textbox", { name: "Title" })

  await dragBy(page, await pointAt(page, 3, 14.02), { x: 0, y: hour * 1.4 })
  await title.waitFor()
  check(
    "a new event's popover names its time",
    await page.getByText("Thursday 17 December, 14:00 to 15:30").first().isVisible(),
  )
  await page.keyboard.type("Tasting")
  await page.keyboard.press("Enter")
  const tasting = async () => {
    const found = (await eventsOf(page)).find((event) => event.title === "Tasting")
    return found && `${wall(found.start)} ${wall(found.end)}`
  }
  await checkValue(harness, "a drag over empty time makes an event", tasting, "2026-12-17T14:00 2026-12-17T15:30")
  await checkValue(
    harness,
    "focus goes back where the new event starts",
    () => focusedName(page),
    "Thursday 17 December, 14:00",
  )

  const free = await pointAt(page, 1, 16.1)
  await page.mouse.click(free.x, free.y)
  await title.waitFor()
  check(
    "a press on empty time starts an event there",
    await page.getByText("Tuesday 15 December, 16:00 to 17:00").first().isVisible(),
  )
  await page.keyboard.press("Escape")
  await title.waitFor({ state: "detached" })
  check("Escape leaves no draft", (await page.locator("[data-slot=event-calendar-draft]").count()) === 0)
}

async function checkAutoScroll({ page, harness }) {
  await open(page, harness, "view=week")
  const scroller = page.locator("[data-slot=event-calendar] [data-slot=scroll-area-viewport]")
  const { box } = await middleOf(scroller)
  const from = await middleOf(named(page, "Retro"))
  const before = await scroller.evaluate((el) => el.scrollTop)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x, box.y + box.height - 6, { steps: 6 })
  const after = await eventually(
    harness,
    () => scroller.evaluate((el) => el.scrollTop >= el.scrollHeight - el.clientHeight - 2),
    true,
  )
  await page.mouse.up()
  const start = await startOf(page, "retro")()
  check("a drag at the edge scrolls the hours", after, `from ${String(before)}`)
  check("the event lands where the scroll took it", start > "2026-12-16T21:00" && start < "2026-12-17", start)
}

async function checkKeys({ page, harness }) {
  await open(page, harness, "view=week")
  await page.locator("[data-slot=event-calendar-slot][tabindex='0']").focus()
  await page.keyboard.press("ArrowRight")
  await page.keyboard.press("ArrowDown")
  await checkValue(harness, "arrows move by day and slot", () => focusedName(page), "Thursday 17 December, 8:15")
  await page.keyboard.press("Enter")
  await page.getByRole("textbox", { name: "Title" }).waitFor()
  await page.keyboard.press("Escape")
  await checkValue(
    harness,
    "closing a new event gives focus back",
    () => focusedName(page),
    "Thursday 17 December, 8:15",
  )
  await page.keyboard.press("ArrowLeft")
  await page.keyboard.press("Tab")
  await checkValue(
    harness,
    "Tab reaches that day's events",
    async () => (await focusedName(page)).split(",")[0],
    "Stand-up",
  )
  await page.keyboard.press("End")
  await checkValue(
    harness,
    "End goes to the day's last event",
    async () => (await focusedName(page)).split(",")[0],
    "Retro",
  )
  await page.keyboard.press("Alt+ArrowDown")
  await checkValue(harness, "Alt and an arrow move an event", startOf(page, "retro"), "2026-12-16T17:15")
  await page.keyboard.press("Alt+ArrowLeft")
  await checkValue(harness, "and to another day", startOf(page, "retro"), "2026-12-15T17:15")
  await checkValue(harness, "focus follows it", () => focusedName(page), "Retro, 17:15 to 18:15, Tuesday 15 December")
  await page.keyboard.press("Alt+Shift+ArrowDown")
  await checkValue(harness, "Alt, Shift and an arrow change its length", endOf(page, "retro"), "2026-12-15T18:30")
  await page.keyboard.press("Escape")
  await checkValue(harness, "Escape puts every step back", startOf(page, "retro"), "2026-12-16T17:00")
  await checkValue(harness, "with its length", endOf(page, "retro"), "2026-12-16T18:00")
  await page.keyboard.press("Enter")
  await page.locator("[data-slot=popover-title]", { hasText: "Retro" }).waitFor()
  await page.keyboard.press("Escape")
  await checkValue(harness, "its details give focus back", async () => (await focusedName(page)).split(",")[0], "Retro")
}

async function checkMonth({ page, harness }) {
  await open(page, harness, "view=month")
  const cell = async (day) => middleOf(page.locator(`[role=gridcell][aria-label^="${day}"]`))
  const [from, to] = [await cell("Monday 7 December"), await cell("Wednesday 9 December")]
  await dragBy(page, { x: from.x, y: from.box.y + from.box.height - 6 }, { x: to.x - from.x, y: 0 })
  await page.getByRole("textbox", { name: "Title" }).fill("Offsite")
  await page.keyboard.press("Enter")
  const offsite = async () => {
    const found = (await eventsOf(page)).find((event) => event.title === "Offsite")
    return found && `${wall(found.start)} ${wall(found.end)}`
  }
  await checkValue(harness, "a drag over days makes an event of those days", offsite, "2026-12-07 2026-12-09")

  const fair = await middleOf(named(page, "Trade fair"))
  const height = from.box.height
  await dragBy(page, fair, { x: 0, y: height })
  await checkValue(harness, "a bar moves to another week", startOf(page, "fair"), "2026-12-15")
  const { box } = await middleOf(named(page, "Trade fair"))
  await dragBy(page, { x: box.x + box.width - 3, y: box.y + box.height / 2 }, { x: from.box.width, y: 0 })
  await checkValue(harness, "a bar's end stretches it", endOf(page, "fair"), "2026-12-18")

  await open(page, harness, "view=month")
  await page.locator("[role=gridcell][tabindex='0']").focus()
  await page.keyboard.press("ArrowDown")
  await checkValue(
    harness,
    "arrows move by week",
    async () => (await focusedName(page)).split(",")[0],
    "Wednesday 23 December",
  )
  await page.keyboard.press("PageDown")
  await checkValue(
    harness,
    "Page Down goes to the next month",
    async () => (await focusedName(page)).split(",")[0],
    "Saturday 23 January",
  )
  await page.keyboard.press("Enter")
  await checkValue(
    harness,
    "Enter opens the day",
    () => page.locator("[data-slot=event-calendar]").getAttribute("data-view"),
    "day",
  )
  check("with focus in its hours", (await focusedName(page)).startsWith("Saturday 23 January"), await focusedName(page))
}

async function checkRejection({ page, harness }) {
  await open(page, harness, "view=week&offline")
  const { hour } = await measureHours(page)
  const retro = named(page, "Retro")
  const from = await middleOf(retro)
  await dragBy(page, from, { x: 0, y: hour })
  await checkNotice(page, harness, "a save that fails says why", "the server didn't answer")
  const back = await middleOf(retro)
  check("and the event goes back", Math.abs(back.y - from.y) < 1, `${String(back.y - from.y)} px away`)
}

async function checkCrowd({ page, harness }) {
  for (const width of [1440, 1100]) {
    // oxlint-disable-next-line no-await-in-loop -- one viewport at a time
    await page.setViewportSize({ width, height: 900 })
    // oxlint-disable-next-line no-await-in-loop -- one viewport at a time
    await open(page, harness, "view=week&crowd")
    // oxlint-disable-next-line no-await-in-loop -- one viewport at a time
    const cut = await page.evaluate(() =>
      [...document.querySelectorAll("[data-slot=event-calendar-busy] [data-calendar-event] > span:first-child")]
        .filter((title) => title.scrollWidth > title.clientWidth + 1 && title.clientWidth < 48)
        .map((title) => `${title.textContent} ${String(title.clientWidth)}px`),
    )
    check(`at ${String(width)} px a busy time's names can be read`, cut.length === 0, cut.join(", "))
  }
  await page.locator("[data-slot=event-calendar-more]").first().click()
  await page.locator("[data-slot=popover-content] [data-slot=event-calendar-listed]").first().waitFor()
  const listed = await page.locator("[data-slot=event-calendar-listed]").count()
  check("the rest are behind their count", listed >= 4, `${String(listed)} listed`)
  await page.setViewportSize({ width: 1100, height: 900 })
}

async function checkShortEvents({ page, harness }) {
  for (const width of [1440, 1100, 900]) {
    // oxlint-disable-next-line no-await-in-loop -- one viewport at a time
    await page.setViewportSize({ width, height: 900 })
    // oxlint-disable-next-line no-await-in-loop -- one viewport at a time
    await open(page, harness, "view=week&locale=en-US")
    // oxlint-disable-next-line no-await-in-loop -- one viewport at a time
    const short = await page.evaluate(() =>
      [
        ...document.querySelectorAll('[data-calendar-surface=hours] [data-calendar-event][aria-label^="Stand-up,"]'),
      ].map((event) => {
        const [title, time] = event.children
        const words = title.firstElementChild ?? title
        const isBeside = time.getBoundingClientRect().top < event.getBoundingClientRect().bottom - 3
        return { isCut: words.scrollWidth > words.clientWidth + 1, isBeside }
      }),
    )
    const cut = short.filter(({ isCut, isBeside }) => isCut && isBeside).length
    check(
      `at ${String(width)} px a short event's time never cuts its title`,
      short.length > 0 && cut === 0,
      `${String(cut)} of ${String(short.length)}`,
    )
  }
  await page.setViewportSize({ width: 1100, height: 900 })
}

async function checkRightToLeft({ page, harness }) {
  await open(page, harness, "view=week&dir=rtl&locale=en-GB")
  const { day } = await measureHours(page)
  await dragBy(page, await middleOf(named(page, "Retro")), { x: -day, y: 0 })
  await checkValue(
    harness,
    "right to left: a drag to the left goes a day on",
    startOf(page, "retro"),
    "2026-12-17T17:00",
  )
  await open(page, harness, "view=week&dir=rtl&locale=en-GB")
  await page.locator("[data-slot=event-calendar-slot][tabindex='0']").focus()
  await page.keyboard.press("ArrowLeft")
  await checkValue(
    harness,
    "right to left: the left arrow goes a day on",
    () => focusedName(page),
    "Thursday 17 December, 8:00",
  )
}

async function checkPreferences({ page, harness }) {
  await page.emulateMedia({ forcedColors: "active", reducedMotion: "reduce" })
  await open(page, harness, "view=week")
  const event = named(page, "Retro")
  await page.keyboard.press("Tab")
  await event.focus()
  const look = await event.evaluate((el) => {
    const { borderTopWidth, outlineStyle, outlineWidth } = getComputedStyle(el)
    return {
      border: borderTopWidth,
      outlineStyle,
      outlineWidth: Number.parseFloat(outlineWidth),
    }
  })
  check("forced colours: an event keeps an edge", Number.parseFloat(look.border) >= 1, look.border)
  const outlined = look.outlineStyle === "solid" && look.outlineWidth >= 2
  check("forced colours: focus is an outline", outlined, `${look.outlineStyle} ${String(look.outlineWidth)}px`)
  const { hour } = await measureHours(page)
  await dragBy(page, await middleOf(event), { x: 0, y: hour }, { drop: false })
  await page.keyboard.press("Escape")
  check("reduced motion: an event goes back at once", (await lifted(page)) === 0)
  await page.mouse.up()
  await page.emulateMedia({
    forcedColors: "none",
    reducedMotion: "no-preference",
  })
}

// Spec: WCAG 2.5.3, Label in Name: a person who speaks what they read reaches the event or the day.
async function checkNames({ page, harness }) {
  for (const locale of ["en-GB", "en-US"]) {
    for (const view of ["month", "week", "day", "list"]) {
      // oxlint-disable-next-line no-await-in-loop -- one view at a time
      await open(page, harness, `view=${view}&locale=${locale}&crowd`)
      // oxlint-disable-next-line no-await-in-loop -- one view at a time
      await page.addScriptTag({ path: axePath })
      // oxlint-disable-next-line no-await-in-loop -- one view at a time
      const wrong = await page.evaluate(async () => {
        const { violations } = await globalThis.axe.run("[data-slot=event-calendar]", {
          runOnly: ["label-content-name-mismatch"],
        })
        // Spec: a month's day holds its events, each with its own name. The day's own label is its number.
        return violations.flatMap(({ nodes }) =>
          nodes
            .filter(
              ({ target }) =>
                !document.querySelector(target.join(" ")).matches("[role=gridcell]:has([data-calendar-event])"),
            )
            .map(({ html }) => html.slice(0, 160)),
        )
      })
      check(`${locale} ${view}: names hold what they show`, wrong.length === 0, wrong.slice(0, 3).join("\n"))
    }
  }
}

async function fingerOn(phone, harness) {
  const cdp = await phone.context().newCDPSession(phone)
  const touch = (type, at) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: at ? [{ x: Math.round(at.x), y: Math.round(at.y) }] : [],
    })
  const slide = async (from, to, steps = 8) => {
    for (let step = 1; step <= steps; step += 1) {
      const part = step / steps
      // oxlint-disable-next-line no-await-in-loop -- one finger, one place after another
      await touch("touchMove", {
        x: from.x + (to.x - from.x) * part,
        y: from.y + (to.y - from.y) * part,
      })
      // oxlint-disable-next-line no-await-in-loop -- one finger, one place a frame
      await harness.nextFrame()
    }
  }
  return { touch, slide }
}

async function checkPhoneMonth({ page: phone, harness }) {
  const { touch, slide } = await fingerOn(phone, harness)
  await open(phone, harness, "view=month")
  const heading = phone.locator("[data-slot=event-calendar] h2")
  await phone.locator('[role=gridcell][aria-label^="Thursday 10 December"]').tap()
  check("phone: a day pressed lists its events", await phone.getByText("Supplier call").first().isVisible())
  const grid = await middleOf(phone.locator("[data-calendar-surface=days]"))
  const month = { from: { x: 320, y: grid.y }, to: { x: 90, y: grid.y + 8 } }
  await touch("touchStart", month.from)
  await slide(month.from, month.to)
  await touch("touchEnd")
  await checkValue(
    harness,
    "phone: a swipe goes to the next month",
    async () => (await heading.textContent()).trim(),
    "January 2027",
  )
}

async function checkPhoneWeek({ page: phone, harness }) {
  const { touch, slide } = await fingerOn(phone, harness)
  await open(phone, harness, "view=week")
  const small = await phone.evaluate(() =>
    [...document.querySelectorAll("[data-slot=event-calendar-day]")].some(
      (el) => el.getBoundingClientRect().height < 44,
    ),
  )
  check("phone: a week's days are 44px tall", !small)
  const scroller = phone.locator("[data-slot=event-calendar] [data-slot=scroll-area-viewport]")
  const retro = named(phone, "Retro")
  await retro.scrollIntoViewIfNeeded()
  const top = () => scroller.evaluate((el) => el.scrollTop)
  const settledTop = await scrollSettles(harness, top)
  const start = await middleOf(retro)
  await touch("touchStart", start)
  await slide(start, { x: start.x, y: start.y + 90 })
  await touch("touchEnd")
  const scrolledTop = await scrollSettles(harness, top)
  check(
    "phone: a short drag scrolls",
    Math.abs(scrolledTop - settledTop) > 30,
    `${String(settledTop)} to ${String(scrolledTop)}`,
  )
  check("phone: and moves nothing", (await startOf(phone, "retro")()) === "2026-12-16T17:00")

  await retro.scrollIntoViewIfNeeded()
  await scrollSettles(harness, top)
  const { hour } = await measureHours(phone)
  const held = await middleOf(retro)
  await touch("touchStart", held)
  // Spec: a finger that stays picks the event up after the hold, which marks it lifted.
  await phone.locator("[data-calendar-event][data-lifted]").waitFor({ state: "attached" })
  await slide(held, { x: held.x, y: held.y - hour })
  await touch("touchEnd")
  await checkValue(harness, "phone: a held event moves", startOf(phone, "retro"), "2026-12-16T16:00")
  const grip = phone.locator("[data-calendar-handle]")
  await grip.waitFor()
  const end = await middleOf(grip)
  check(
    "phone: its grip is within a finger's reach",
    end.box.height >= 44 && end.box.width >= 44,
    `${String(Math.round(end.box.width))} by ${String(Math.round(end.box.height))}`,
  )
  await touch("touchStart", end)
  await slide(end, { x: end.x, y: end.y + hour })
  await touch("touchEnd")
  await checkValue(harness, "phone: the grip changes its length", endOf(phone, "retro"), "2026-12-16T18:00")
}

function countReactCommits() {
  globalThis.reactCommits = 0
  // oxlint-disable-next-line no-underscore-dangle -- the name React looks for
  globalThis.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true,
    renderers: new Map(),
    inject: () => 1,
    onCommitFiberRoot: () => {
      globalThis.reactCommits += 1
    },
    onCommitFiberUnmount: () => undefined,
    onPostCommitFiberRoot: () => undefined,
  }
}

await withShowcaseE2E(
  async ({ e2e }) => {
    await e2e.assertFlows([
      { id: "week-drags", run: checkWeekDrags },
      { id: "creating", run: checkCreating },
      { id: "auto-scroll", run: checkAutoScroll },
      { id: "keys", run: checkKeys },
      { id: "month", run: checkMonth },
      { id: "rejection", run: checkRejection },
      { id: "crowd", run: checkCrowd },
      { id: "short-events", run: checkShortEvents },
      { id: "right-to-left", run: checkRightToLeft },
      { id: "preferences", run: checkPreferences },
      { id: "names", run: checkNames },
      { id: "phone-names", profile: "phone", run: checkNames },
      { id: "phone-month", profile: "phone", run: checkPhoneMonth },
      { id: "phone-week", profile: "phone", run: checkPhoneWeek },
    ])
  },
  {
    route: "/?demo=blank",
    requireHarness: false,
    // Spec: each flow loads its own demo, which drops the frozen styles, and the drags check the return animation.
    freezeFlowAnimations: false,
    lanes: 4,
    initScripts: [countReactCommits],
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
  console.error(`\n${String(failures.length)} event calendar checks failed`)
  process.exitCode = 1
}
