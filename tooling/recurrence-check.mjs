import { withShowcaseE2E } from "./showcase-browser.mjs"

const failures = []
const cpuRate = Math.max(1, Number(process.env.CHECK_CPU_THROTTLE ?? 1))

function check(label, ok, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${detail ? `: ${detail}` : ""}`)
  if (!ok) failures.push(label)
}

const eventsOf = (page) => page.evaluate(() => JSON.parse(document.querySelector("[data-testid=events]").textContent))
const eventOf = async (page, id) => (await eventsOf(page)).find((event) => event.id === id)
const linesOf = (page, id) => async () => JSON.stringify((await eventOf(page, id))?.recurrence ?? null)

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
  await page.goto(`${new URL(page.url()).origin}/?demo=recurrence-check&${query}`)
  await page.locator("[data-slot=event-calendar]").waitFor()
  await harness.settleAnimations()
}

const named = (page, name, day) =>
  page.locator(`[data-calendar-event][aria-label^="${name}"]${day ? `[aria-label*="${day}"]` : ""}`)
const scopeDialog = (page) => page.locator("[data-calendar-scope]")

async function askToDelete(page, harness, name, day) {
  await named(page, name, day)
    .first()
    .click({ position: { x: 10, y: 5 } })
  await page.getByRole("button", { name: /^Delete event/ }).click()
  await scopeDialog(page).waitFor()
  await harness.settleAnimations()
}

async function checkField({ page, harness }) {
  await open(page, harness)
  const planning = linesOf(page, "planning")
  await page.getByRole("combobox", { name: "Repeats" }).click()
  await page.getByRole("option", { name: "Daily" }).click()
  await checkValue(harness, "a preset writes its rule", planning, JSON.stringify(["RRULE:FREQ=DAILY"]))
  await checkValue(
    harness,
    "and the calendar shows each of its dates from the start",
    () => named(page, "Planning,").count(),
    6,
  )
  await page.getByRole("button", { name: "Skip 16 December 2026, 9:00" }).click()
  await checkValue(
    harness,
    "a skip writes an EXDATE on the zone",
    planning,
    JSON.stringify(["RRULE:FREQ=DAILY", "EXDATE;TZID=Europe/Madrid:20261216T090000"]),
  )
  await checkValue(harness, "and that date leaves the calendar", () => named(page, "Planning,", "Wednesday").count(), 0)
  await checkValue(
    harness,
    "the sentence says it",
    () => page.locator("[data-slot=recurrence-field-rule] [aria-live]").textContent(),
    "Daily, at 9:00, except 16 Dec",
  )
  await page.getByRole("radio", { name: "After" }).click()
  await checkValue(
    harness,
    "an end after a number writes COUNT",
    planning,
    JSON.stringify(["RRULE:FREQ=DAILY;COUNT=10", "EXDATE;TZID=Europe/Madrid:20261216T090000"]),
  )
}

async function checkDeleteScopes({ page, harness }) {
  await open(page, harness)
  await askToDelete(page, harness, "Stand-up,", "Wednesday")
  check("the dialog asks with this event chosen", await page.getByRole("radio", { name: "This event" }).isChecked())
  check(
    "its delete asks an agent's person first",
    (await page.getByRole("button", { name: "Delete", exact: true }).getAttribute("data-agent-confirm")) !== null,
  )
  const standUps = () => named(page, "Stand-up,").count()
  await checkValue(harness, "while it asks, this event hides only that date", standUps, 3)
  await page.keyboard.press("ArrowDown")
  check("arrows choose another reach", await page.getByRole("radio", { name: "This and following events" }).isChecked())
  await checkValue(harness, "and the calendar shows it: the dates from that one go", standUps, 2)
  await page.keyboard.press("ArrowDown")
  await checkValue(harness, "all events hides every date while it asks", standUps, 0)
  await page.keyboard.press("ArrowUp")
  await checkValue(harness, "and going back shows them again", standUps, 2)
  await page.getByRole("button", { name: "Delete", exact: true }).click()
  await checkValue(
    harness,
    "this and following ends the series with UNTIL",
    linesOf(page, "stand-up"),
    JSON.stringify(["RRULE:FREQ=WEEKLY;UNTIL=20261216T082959Z;BYDAY=MO,TU,WE,TH,FR"]),
  )
  await checkValue(harness, "and the dates after it go", () => named(page, "Stand-up,").count(), 2)
  await page.getByRole("button", { name: "Undo" }).click()
  await checkValue(
    harness,
    "Undo puts the series back",
    linesOf(page, "stand-up"),
    JSON.stringify(["RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR", "EXDATE;TZID=Europe/Madrid:20261218T093000"]),
  )

  await askToDelete(page, harness, "Stand-up,", "Thursday")
  await page.keyboard.press("Escape")
  await scopeDialog(page).waitFor({ state: "hidden" })
  await checkValue(
    harness,
    "Escape leaves the date where it was",
    () => named(page, "Stand-up,", "Thursday").count(),
    1,
  )
}

async function checkKeyboardMove({ page, harness }) {
  await open(page, harness)
  await named(page, "One to one,", "Thursday").focus()
  await page.keyboard.press("Alt+ArrowDown")
  await page.keyboard.press("Enter")
  await scopeDialog(page).waitFor()
  await harness.settleAnimations()
  check(
    "a keyboard move asks too, the date shown where it goes",
    (await named(page, "One to one, 16:15", "Thursday 17 December").count()) === 1,
  )
  await page.getByRole("radio", { name: "All events" }).click()
  await checkValue(
    harness,
    "all events shows every date moved while it asks",
    () => named(page, "One to one, 16:15", "Monday 14 December").count(),
    1,
  )
  await page.getByRole("radio", { name: "This event" }).click()
  await checkValue(
    harness,
    "and this event puts the others back",
    () => named(page, "One to one, 16:00", "Monday 14 December").count(),
    1,
  )
  await page.getByRole("button", { name: "OK" }).click()
  await checkValue(
    harness,
    "this event skips the date in the series",
    async () => (await eventOf(page, "one-to-one"))?.recurrence.at(-1),
    "EXDATE;TZID=Europe/Madrid:20261217T160000",
  )
  const own = await eventOf(page, "one-to-one@20261217T1600")
  check(
    "and keeps it on its own, tied to the series",
    own?.seriesId === "one-to-one" && own.start === "2026-12-17T15:15:00.000Z",
    JSON.stringify(own),
  )
}

async function checkPhone({ page, harness }) {
  await open(page, harness, "view=day")
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  check("phone: nothing is wider than the screen", overflow <= 0, `${String(overflow)}px over`)
  const toggles = await page
    .locator("[data-slot=recurrence-field-builder] [data-slot=toggle]")
    .evaluateAll((all) => all.map((toggle) => toggle.getBoundingClientRect().height))
  check("phone: day and month toggles are there", toggles.length === 19, String(toggles.length))
  await askToDelete(page, harness, "Stand-up,", "Wednesday")
  const choices = await page
    .locator("[data-calendar-scope] label")
    .evaluateAll((all) => all.map((label) => label.getBoundingClientRect().height))
  check(
    "phone: each reach is a finger's height",
    choices.length === 3 && choices.every((height) => height >= 44),
    choices.map(Math.round).join(", "),
  )
  await page.getByRole("radio", { name: "All events" }).tap()
  await page.getByRole("button", { name: "Delete", exact: true }).tap()
  await checkValue(
    harness,
    "phone: all events removes the series",
    async () => (await eventOf(page, "stand-up")) === undefined,
    true,
  )
}

async function checkRightToLeft({ page, harness }) {
  await open(page, harness, "dir=rtl&locale=ar")
  const order = await page.evaluate(() => {
    const [first, second] = document.querySelectorAll(
      "[data-slot=recurrence-field] [data-slot=toggle-group] [data-slot=toggle]",
    )
    return first.getBoundingClientRect().left > second.getBoundingClientRect().left
  })
  check("right to left: the week runs from the right", order)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  check("right to left: nothing spills", overflow <= 0, `${String(overflow)}px over`)
}

async function checkPreferences({ page, harness }) {
  await page.emulateMedia({ reducedMotion: "reduce", forcedColors: "active" })
  await open(page, harness)
  await askToDelete(page, harness, "Stand-up,", "Wednesday")
  const marked = await page.evaluate(() => {
    const radio = document.querySelector("[data-calendar-scope] [data-checked]")
    const style = radio && getComputedStyle(radio)
    return style ? style.borderStyle !== "none" || style.outlineStyle !== "none" : false
  })
  check("forced colours: the chosen reach still has its edge", marked)
  const moving = await page.evaluate(
    () => document.getAnimations().filter((animation) => animation.playState === "running").length,
  )
  check("reduced motion: the dialog doesn't animate", moving === 0, `${String(moving)} running`)
  await page.keyboard.press("Escape")
  await page.emulateMedia({ reducedMotion: null, forcedColors: null })
}

await withShowcaseE2E(
  async ({ e2e }) => {
    await e2e.assertFlows([
      { id: "field", run: checkField },
      { id: "delete-scopes", run: checkDeleteScopes },
      { id: "keyboard-move", run: checkKeyboardMove },
      { id: "right-to-left", run: checkRightToLeft },
      { id: "preferences", run: checkPreferences },
      { id: "phone", profile: "phone", run: checkPhone },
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
  console.error(`\n${String(failures.length)} recurrence checks failed`)
  process.exitCode = 1
}
