import { mkdirSync } from "node:fs"
import { createRequire } from "node:module"
import { join, resolve } from "node:path"

import { focusMark, focusMarkResult } from "./focus-mark.mjs"
import { withShowcaseDemo } from "./showcase-browser.mjs"

const axePath = createRequire(import.meta.url).resolve("axe-core/axe.min.js")
const flag = process.argv.indexOf("--screenshots")
const shots = flag === -1 ? undefined : resolve(process.argv[flag + 1] ?? "screenshots/server-data")
if (shots) mkdirSync(shots, { recursive: true })

const failures = []

function check(label, ok, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${detail ? `: ${detail}` : ""}`)
  if (!ok) failures.push(label)
}

const widths = [1440, 390]
const schemes = ["light", "dark"]
const uis = [
  { ui: "search", hash: "#?q=login" },
  { ui: "chips", hash: "#?status=open,blocked&points=gte:3" },
  { ui: "panel", hash: "#?status=blocked" },
]

function status(page) {
  return page.locator("[data-slot=server-data-table-footer] output")
}

let runs = 0

async function open(page, { ui, hash = "", width, scheme, delay = 500 }) {
  await page.setViewportSize({ width, height: width > 800 ? 900 : 844 })
  const origin = new URL(page.url()).origin
  runs += 1
  await page.goto(`${origin}/?demo=server-data-check&ui=${ui}&delay=${String(delay)}&run=${String(runs)}${hash}`)
  await status(page)
    .filter({ hasText: /^Showing|^No results/ })
    .waitFor()
  if (scheme === "dark")
    await page.evaluate(() => {
      document.documentElement.classList.remove("light")
      document.documentElement.classList.add("dark")
      document.documentElement.dataset.colorScheme = "dark"
    })
}

async function axe(page) {
  if (!(await page.evaluate(() => "axe" in window))) await page.addScriptTag({ path: axePath })
  return page.evaluate(async () => {
    const result = await window.axe.run(document.querySelector("main"), { resultTypes: ["violations"] })
    return result.violations.map((violation) => `${violation.id} (${String(violation.nodes.length)})`)
  })
}

function overlaps(page) {
  return page.evaluate(() => {
    const selector = [
      "[data-slot=server-filters] button",
      "[data-slot=server-filters] input",
      "[data-slot=server-data-table-footer] output",
      "[data-slot=server-data-table-footer] button",
      "[data-slot=server-data-table-footer] [role=combobox]",
    ].join(",")
    const elements = [...document.querySelectorAll(selector)].filter((element) => element.getClientRects().length > 0)
    const found = []
    for (const [index, a] of elements.entries()) {
      for (const b of elements.slice(index + 1)) {
        if (a.contains(b) || b.contains(a)) continue
        const one = a.getBoundingClientRect()
        const two = b.getBoundingClientRect()
        const width = Math.min(one.right, two.right) - Math.max(one.left, two.left)
        const height = Math.min(one.bottom, two.bottom) - Math.max(one.top, two.top)
        if (width > 1 && height > 1)
          found.push(`${a.textContent?.trim() || a.tagName} × ${b.textContent?.trim() || b.tagName}`)
      }
    }
    return found
  })
}

async function settle(page) {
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

async function checkListInScrollArea(page) {
  await page.setViewportSize({ width: 800, height: 700 })
  await page.goto(`${new URL(page.url()).origin}/?demo=server-data-check&ui=scroll-area&delay=50`)
  const rows = page.locator("[data-slot=list-item]")
  await rows.first().waitFor()
  const footer = page.locator("[data-slot=server-list-footer] output")
  const viewport = page.locator("[data-testid=list-scroll] [data-slot=scroll-area-viewport]")
  const first = await footer.textContent()
  check("ServerList in a ScrollArea: one page before any scroll", first?.startsWith("Showing 1–20 "), first)
  const before = await viewport.evaluate((el) => {
    el.scrollTop = el.scrollHeight - el.clientHeight - 150
    return el.scrollTop
  })
  await footer.filter({ hasText: /^Showing 1–40 / }).waitFor()
  check("ServerList in a ScrollArea: the next page loads 200px before its end", before > 0, `${before}px`)
  // Spec: a page that lands while the viewport is still within 200px of the end loads the next one at once, so a
  // scroll brings at most two pages; more would mean the list loads ahead of the scroll.
  const shownOf = () => footer.evaluate((el) => Number(/^Showing 1–(\d+) /u.exec(el.textContent ?? "")?.[1] ?? 0))
  let shown = await shownOf()
  let largest = 0
  while (shown < 312) {
    await viewport.evaluate((el) => el.scrollTo(0, el.scrollHeight))
    await page.waitForFunction((previous) => {
      const now = /^Showing 1–(\d+) /u.exec(
        document.querySelector("[data-slot=server-list-footer] output")?.textContent ?? "",
      )
      return now !== null && Number(now[1]) > previous
    }, shown)
    const next = await shownOf()
    largest = Math.max(largest, next - shown)
    shown = next
  }
  check("ServerList in a ScrollArea: a scroll loads at most two pages", largest > 0 && largest <= 40, `${largest} rows`)
  await footer.filter({ hasText: "Showing 1–312 " }).waitFor()
  const rendered = await rows.count()
  check("ServerList in a ScrollArea: 312 rows virtualize", rendered > 0 && rendered < 120, `${rendered} rendered`)
  await viewport.evaluate((el) => el.scrollTo(0, 0))
  const firstRow = page.locator('[data-slot="list-item"][data-item-id="T-001"]')
  await firstRow.waitFor()
  await firstRow.getByRole("button").first().focus()
  for (let press = 0; press < 30; press++) await page.keyboard.press("ArrowDown")
  await page.evaluate(
    () =>
      new Promise((done) => {
        requestAnimationFrame(() => requestAnimationFrame(() => done()))
      }),
  )
  const focus = await viewport.evaluate((el) => {
    const row = document.activeElement.closest("[data-slot=list-item]")
    const box = document.activeElement.getBoundingClientRect()
    const view = el.getBoundingClientRect()
    return {
      id: row?.dataset.itemId ?? null,
      inside: box.top >= view.top - 1 && box.bottom <= view.bottom + 1,
      scrolled: Math.round(el.scrollTop),
      page: Math.round(scrollY),
    }
  })
  check(
    "ServerList in a ScrollArea: arrow keys move to the 31st row, its control in view, and the page stays put",
    focus.id === "T-031" && focus.inside && focus.scrolled > 0 && focus.page === 0,
    JSON.stringify(focus),
  )
  const hidden = await viewport.evaluate((el) => ({
    native: getComputedStyle(el).scrollbarWidth,
    drawn: getComputedStyle(el.parentElement.querySelector("[data-slot=scroll-area-scrollbar]")).display,
  }))
  check("ServerList in a ScrollArea: Eskais draws the scrollbar", hidden.native === "none" && hidden.drawn !== "none")
}

const row = (table, index) => `[data-testid=${table}] tbody tr:nth-child(${String(index)})`

async function checkFocusMarks(page, scheme) {
  await page.setViewportSize({ width: 1100, height: 1000 })
  await page.goto(`${new URL(page.url()).origin}/?demo=server-data-check&ui=focus`)
  await page.getByTestId("focus-cells-pinned").waitFor()
  await page.evaluate((dark) => {
    document.documentElement.classList.toggle("dark", dark)
    document.documentElement.classList.toggle("light", !dark)
  }, scheme === "dark")
  await page.keyboard.press("Tab")
  const mark = async (label, selector, scrolled = 0) => {
    const target = page.locator(selector)
    await target.focus()
    await target.evaluate((element, left) => {
      const viewport = element.closest("[data-slot=scroll-area-viewport]")
      if (viewport) viewport.scrollLeft = left
    }, scrolled)
    await settle(page)
    if (shots) await page.screenshot({ path: join(shots, `focus-${scheme}-${label.replaceAll(/\W+/g, "-")}.png`) })
    const measured = await focusMark(page)
    const { ok, detail } = focusMarkResult(measured)
    check(`focus ${scheme}: ${label} has a 2px outline at 3:1 on every edge`, ok, detail)
    if (label.includes("selected")) check(`focus ${scheme}: ${label} is selected`, measured.selected)
  }
  await mark("a row", row("focus-rows", 2))
  await mark("a selected row", row("focus-rows", 3))
  await mark("the last row", row("focus-rows", 5))
  await mark("a cell", `${row("focus-cells", 2)} td:nth-child(3)`)
  await mark("a selected row's cell", `${row("focus-cells", 3)} td:nth-child(3)`)
  await mark("a row under a pinned column", row("focus-rows-pinned", 2), 200)
  await mark("a pinned cell", `${row("focus-cells-pinned", 2)} td:first-child`, 200)
}

await withShowcaseDemo(async (page) => {
  for (const scheme of schemes) await checkFocusMarks(page, scheme)
  await checkListInScrollArea(page)
  for (const { ui, hash } of uis) {
    for (const width of widths) {
      for (const scheme of schemes) {
        const label = `${ui} ${String(width)}px ${scheme}`
        await open(page, { ui, hash, width, scheme, delay: 0 })
        const dark = await page.evaluate(() => document.documentElement.classList.contains("dark"))
        check(`${label}: color scheme applied`, dark === (scheme === "dark"))
        if (ui === "panel") {
          await page.getByRole("button", { name: /^Filters/ }).click()
          await (
            width > 800
              ? page.getByRole("complementary", { name: "Filters" })
              : page.getByRole("dialog", { name: "Filters" })
          ).waitFor()
        }
        await settle(page)
        const violations = await axe(page)
        check(`${label}: 0 axe violations`, violations.length === 0, violations.join(", "))
        const scroll = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
        check(`${label}: no horizontal scroll`, scroll <= 0, `${String(scroll)}px`)
        if (width > 800) {
          const table = await page.evaluate(() => {
            const scroller = document.querySelector("[data-slot=data-table] [data-slot=scroll-area-viewport]")
            return scroller ? scroller.scrollWidth - scroller.clientWidth : 0
          })
          check(`${label}: the table fits without scrolling sideways`, table <= 0, `${String(table)}px`)
        }
        const overlapping = await overlaps(page)
        check(`${label}: no overlapping controls`, overlapping.length === 0, overlapping.join("; "))
        if (shots) await page.screenshot({ path: join(shots, `${ui}-${String(width)}-${scheme}.png`), fullPage: true })
      }
    }
  }

  for (const width of widths) {
    await open(page, { ui: "search", width, scheme: "light", delay: 700 })
    const next = page.getByRole("button", { name: "Next page" })
    check(
      `${String(width)}px: the live region says what is shown`,
      (await status(page).textContent()) === "Showing 1–10 of 312",
    )
    await next.click()
    const quiet = await status(page).textContent()
    check(`${String(width)}px: no "Loading…" before 400 ms`, quiet !== "Loading…", JSON.stringify(quiet))
    await status(page).filter({ hasText: "Loading…" }).waitFor({ timeout: 2000 })
    check(`${String(width)}px: "Loading…" once the load takes 400 ms`, true)
    await status(page).filter({ hasText: "Showing 11–20 of 312" }).waitFor()
    check(`${String(width)}px: the live region after paging`, true)
    check(
      `${String(width)}px: focus stays on Next page`,
      await next.evaluate((element) => element === document.activeElement || element.contains(document.activeElement)),
    )
    check(`${String(width)}px: the page is in the URL`, (await page.evaluate(() => location.hash)).includes("page=2"))
    const rows = page.getByRole("table", { name: "Tasks" }).locator("tbody tr")
    check(
      `${String(width)}px: row navigation starts at the first row`,
      (await rows.first().getAttribute("tabindex")) === "0",
    )
    await page.keyboard.press("Shift+Tab")
    await page.keyboard.press("Tab")
    check(
      `${String(width)}px: focus moved by keyboard, not by the load`,
      await next.evaluate((element) => element === document.activeElement || element.contains(document.activeElement)),
    )
  }

  await open(page, { ui: "chips", width: 1440, scheme: "light", delay: 0 })
  await page.getByRole("button", { name: "Add filter" }).click()
  await page.getByRole("menuitem", { name: "Status" }).click()
  await page.getByRole("checkbox", { name: "Done" }).click()
  await status(page)
    .filter({ hasText: /of 78$/ })
    .waitFor()
  await page.keyboard.press("Escape")
  check("chips: a pick filters at once", await page.getByRole("button", { name: "Status: Done" }).isVisible())
  check("chips: the filter is in the URL", (await page.evaluate(() => location.hash)).includes("status=done"))

  const chipNames = () =>
    page
      .locator("[data-slot=filter-chip] [aria-haspopup=dialog]")
      .evaluateAll((chips) => chips.map((chip) => chip.textContent))
  await open(page, { ui: "chips", hash: "#?points=gte:3", width: 1440, scheme: "light", delay: 0 })
  await page.getByRole("button", { name: "Add filter" }).click()
  await page.getByRole("menuitem", { name: "Status" }).click()
  const drafted = await chipNames()
  await page.getByRole("checkbox", { name: "Open" }).click()
  await page.getByRole("button", { name: "Status: Open" }).waitFor()
  const picked = await chipNames()
  await page.keyboard.press("Escape")
  const closed = await chipNames()
  const order = [drafted, picked, closed].map((names) => names.join(" | "))
  check(
    "chips: a new chip keeps its place when set",
    order.join(" / ") === "Points: ≥ 3 | Status / Points: ≥ 3 | Status: Open / Points: ≥ 3 | Status: Open",
    order.join(" / "),
  )

  await open(page, { ui: "panel", width: 1440, scheme: "light", delay: 0 })
  await page.getByRole("button", { name: /^Filters/ }).click()
  const side = page.getByRole("complementary", { name: "Filters" })
  await side.getByRole("checkbox", { name: "Blocked" }).waitFor()
  check("panel 1440px: a side panel, not a dialog", (await page.getByRole("dialog").count()) === 0)
  await side.getByRole("checkbox", { name: "Blocked" }).click()
  await side.getByRole("button", { name: "Apply filters" }).click()
  await page.getByRole("button", { name: "Filters 1" }).waitFor()
  check("panel 1440px: Apply filters and the trigger counts them", true)

  await open(page, { ui: "panel", width: 390, scheme: "light", delay: 0 })
  await page.getByRole("button", { name: /^Filters/ }).click()
  const sheet = page.getByRole("dialog", { name: "Filters" })
  await sheet.waitFor()
  check("panel 390px: a bottom sheet", (await sheet.getAttribute("data-side")) === "bottom")
  await sheet.getByRole("checkbox", { name: "Open" }).click()
  await sheet.getByRole("button", { name: "Apply filters" }).click()
  await sheet.waitFor({ state: "hidden" })
  check("panel 390px: Apply closes the sheet", true)
})

if (failures.length > 0) {
  console.error(`\n${String(failures.length)} server data checks failed`)
  process.exit(1)
}
console.log(`\nServer data check passed${shots ? `; screenshots in ${shots}` : ""}.`)
