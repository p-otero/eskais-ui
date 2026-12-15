import { mkdirSync } from "node:fs"
import { join, resolve } from "node:path"

import { withShowcaseE2E } from "./showcase-browser.mjs"

const failures = []
const shotsArg = process.argv.find((arg) => arg.startsWith("--screenshots="))
const shots = shotsArg ? resolve(shotsArg.slice("--screenshots=".length)) : undefined
if (shots) mkdirSync(shots, { recursive: true })

function check(label, ok, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${detail ? `: ${detail}` : ""}`)
  if (!ok) failures.push(label)
}

async function settleFrames(page, count = 2) {
  await page.evaluate(
    (n) =>
      new Promise((done) => {
        let left = n
        const step = () => {
          left -= 1
          if (left <= 0) done()
          else requestAnimationFrame(step)
        }
        requestAnimationFrame(step)
      }),
    count,
  )
}

async function shot(page, file) {
  if (!shots) return
  await settleFrames(page, 2)
  await page.screenshot({ path: join(shots, file), animations: "disabled" })
  console.log(`     ${join(shots, file)}`)
}

async function open(page, origin, width, scheme = "light") {
  await page.setViewportSize({ width, height: 900 })
  await page.goto(`${origin}/?demo=document-workspace`)
  await page.evaluate((dark) => {
    localStorage.clear()
    document.documentElement.classList.toggle("dark", dark)
    document.documentElement.dataset.colorScheme = dark ? "dark" : "light"
  }, scheme === "dark")
  await page.getByRole("region", { name: "Document" }).waitFor()
  await page.locator(".cm-content").waitFor()
  await page.evaluate(() => document.fonts.ready)
}

const editorHasFocus = (page) => page.evaluate(() => document.activeElement?.closest(".cm-content") !== null)

const topLine = (page) =>
  page.evaluate(() => {
    const scroller = document.querySelector("[data-slot=markdown-editor-viewport]")
    const top = scroller.getBoundingClientRect().top
    const lines = [...document.querySelectorAll(".cm-line")]
    return lines.find((line) => line.getBoundingClientRect().bottom > top + 2)?.textContent ?? ""
  })

async function wide(page, origin) {
  await open(page, origin, 1440)
  const files = page.getByRole("button", { name: "Files", exact: true })
  const nav = page.getByRole("navigation", { name: "Files" })
  check("wide: the explorer is a named navigation column", await nav.isVisible())
  check(
    "wide: the aside is a named complementary column",
    await page.getByRole("complementary", { name: "Details" }).isVisible(),
  )
  const status = page.locator("[data-slot=document-workspace-status] output")
  check("wide: the save status is a status", (await status.textContent()) === "Saved")

  await files.click()
  await page
    .waitForFunction(
      () => (document.querySelector("[data-slot=resizable-panel]")?.getBoundingClientRect().width ?? 1) < 1,
      undefined,
      { timeout: 2000 },
    )
    .catch(() => {})
  const collapsed = await page
    .locator("[data-slot=resizable-panel]")
    .first()
    .evaluate((panel) => panel.getBoundingClientRect().width)
  check(
    "wide: the Files toggle collapses the column",
    (await files.getAttribute("aria-expanded")) === "false" && collapsed < 1,
    `${collapsed}px`,
  )
  await files.click()
  await nav.waitFor({ state: "visible", timeout: 2000 }).catch(() => {})
  check("wide: and brings it back", (await nav.isVisible()) && (await files.getAttribute("aria-expanded")) === "true")

  await page.locator(".cm-content").click()
  await page.keyboard.press("Control+p")
  const quick = page.getByRole("dialog", { name: "Quick open" })
  check("Ctrl+P opens quick open from inside the editor", await quick.isVisible())
  await page.keyboard.type("risk")
  await page.keyboard.press("Enter")
  await quick.waitFor({ state: "hidden", timeout: 2000 }).catch(() => {})
  await page
    .waitForFunction(
      () =>
        document.querySelector('[role="tab"][aria-selected="true"]')?.textContent?.includes("Risks") &&
        document.activeElement?.closest(".cm-content") !== null,
      undefined,
      { timeout: 3000 },
    )
    .catch(() => {})
  check(
    "quick open: Enter opens the note",
    (await page.getByRole("tab", { name: "Risks" }).getAttribute("aria-selected")) === "true",
  )
  check(
    "quick open: focus goes back to the editor",
    await editorHasFocus(page),
    await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 120)),
  )

  await page.getByRole("tab", { name: "Launch plan" }).click()
  const outline = page.getByRole("navigation", { name: "Outline" })
  await outline.getByRole("button", { name: "Open questions" }).click()
  await page
    .waitForFunction(
      () => {
        if (document.activeElement?.closest(".cm-content") === null) return false
        const scroller = document.querySelector("[data-slot=markdown-editor-viewport]")
        if (!scroller) return false
        const top = scroller.getBoundingClientRect().top
        const first = [...document.querySelectorAll(".cm-line")].find(
          (line) => line.getBoundingClientRect().bottom > top + 2,
        )
        return first?.textContent?.includes("Open questions") ?? false
      },
      undefined,
      { timeout: 2000 },
    )
    .catch(() => {})
  check("outline, edit mode: focus goes to the editor", await editorHasFocus(page))
  const caretLine = await page.evaluate(
    () =>
      document.querySelector(".cm-activeLine")?.textContent ??
      getSelection()?.anchorNode?.parentElement?.closest(".cm-line")?.textContent,
  )
  check("outline, edit mode: the caret is on the heading", caretLine?.includes("Open questions"), caretLine)
  check(
    "outline, edit mode: the heading is scrolled to the top",
    (await topLine(page)).includes("Open questions"),
    await topLine(page),
  )

  await page.getByRole("radio", { name: "Read" }).click()
  await page
    .waitForFunction(
      () => {
        const container = document.querySelector("[data-slot=document-workspace-document]")
        const heading = [...(container?.querySelectorAll("h2") ?? [])].find(
          (node) => node.textContent === "Open questions",
        )
        if (!heading) return false
        return Math.abs(heading.getBoundingClientRect().top - container.getBoundingClientRect().top) < 40
      },
      undefined,
      { timeout: 2000 },
    )
    .catch(() => {})
  const region = page.getByRole("region", { name: "Document" })
  const offset = await page.evaluate(() => {
    const container = document.querySelector("[data-slot=document-workspace-document]")
    const heading = [...container.querySelectorAll("h2")].find((node) => node.textContent === "Open questions")
    return Math.round(heading.getBoundingClientRect().top - container.getBoundingClientRect().top)
  })
  check("mode switch to read keeps the heading at the top", Math.abs(offset) < 40, `${offset}px`)
  await outline.getByRole("button", { name: "Milestones" }).click()
  await page
    .waitForFunction(() => document.activeElement?.textContent === "Milestones", undefined, { timeout: 2000 })
    .catch(() => {})
  const focused = await page.evaluate(() => document.activeElement?.textContent)
  check("outline, read mode: focus moves to the heading", focused === "Milestones", focused)
  await region.evaluate((node) => (node.scrollTop = 0))
  await outline.getByRole("button", { name: "Rollout" }).click()
  await page
    .waitForFunction(() => document.activeElement?.textContent === "Rollout", undefined, { timeout: 2000 })
    .catch(() => {})
  await settleFrames(page, 2)
  const reading = await page.evaluate(() => {
    const container = document.querySelector("[data-slot=document-workspace-document]")
    const top = container.getBoundingClientRect().top + 4
    return [...container.querySelectorAll("h1, h2")].findLast((node) => node.getBoundingClientRect().top <= top)
      ?.textContent
  })
  await page.getByRole("radio", { name: "Edit" }).click()
  await page
    .waitForFunction(
      (heading) => {
        if (!heading) return false
        const scroller = document.querySelector("[data-slot=markdown-editor-viewport]")
        if (!scroller) return false
        const top = scroller.getBoundingClientRect().top
        const first = [...document.querySelectorAll(".cm-line")].find(
          (line) => line.getBoundingClientRect().bottom > top + 2,
        )
        return first?.textContent?.includes(heading) ?? false
      },
      reading,
      { timeout: 2500 },
    )
    .catch(() => {})
  check(
    "mode switch to edit keeps the heading at the top",
    reading !== undefined && (await topLine(page)).includes(reading),
    `${reading} → ${await topLine(page)}`,
  )

  await page.locator(".cm-content").click()
  await page.getByRole("button", { name: "Insert" }).click()
  await page.getByRole("menuitem", { name: "Wikilink" }).click()
  await page
    .waitForFunction(() => document.activeElement?.closest(".cm-content") !== null, undefined, { timeout: 2000 })
    .catch(() => {})
  check("a toolbar menu gives focus back to the editor", await editorHasFocus(page))

  await page.getByRole("button", { name: "Insert" }).click()
  await page.getByRole("menuitem", { name: "Link to a note…" }).click()
  const suggestions = page.locator("[data-slot=trigger-menu-content][data-open]").getByRole("option")
  await suggestions
    .first()
    .waitFor({ timeout: 2000 })
    .catch(() => {})
  check(
    "Link to a note opens the wikilink suggestions from the handle",
    (await suggestions.count()) === 3 && (await editorHasFocus(page)),
    `${String(await suggestions.count())} options`,
  )
  await page.keyboard.press("Escape")

  await page.getByRole("radio", { name: "Conflicts" }).click()
  await page.locator(".cm-content").click()
  await page.keyboard.type(" edited")
  await page
    .getByRole("alert")
    .filter({ hasText: "Changed on another device" })
    .waitFor({ timeout: 4000 })
    .catch(() => {})
  await status
    .filter({ hasText: "Couldn't save" })
    .waitFor({ timeout: 2000 })
    .catch(() => {})
  check(
    "a save conflict shows in the alert region",
    ((await page.getByRole("alert").textContent()) ?? "").includes("Changed on another device"),
  )
  check("and the status says the save failed", (await status.textContent()) === "Couldn't save")
}

async function narrow(page, origin) {
  await open(page, origin, 390)
  check("narrow: no column is shown", (await page.getByRole("navigation", { name: "Files" }).count()) === 0)
  const files = page.getByRole("button", { name: "Files", exact: true })
  await files.click()
  const drawer = page.getByRole("dialog", { name: "Files" })
  await drawer.waitFor()
  check(
    "narrow: the Files toggle opens a drawer with the explorer",
    await drawer.getByRole("navigation", { name: "Files" }).isVisible(),
  )
  check("narrow: the toggle says it's expanded", (await files.getAttribute("aria-expanded")) === "true")
  await drawer.getByRole("link", { name: "Goals" }).click()
  await drawer.waitFor({ state: "hidden", timeout: 2000 }).catch(() => {})
  await page
    .waitForFunction(() => document.activeElement?.closest(".cm-content") !== null, undefined, { timeout: 2000 })
    .catch(() => {})
  check("narrow: choosing a note closes the drawer", !(await drawer.isVisible()))
  check(
    "narrow: the note opens",
    (await page.getByRole("tab", { name: "Goals" }).getAttribute("aria-selected")) === "true",
  )
  check("narrow: focus goes back to the editor", await editorHasFocus(page))

  const details = page.getByRole("button", { name: "Details", exact: true })
  await details.click()
  const aside = page.getByRole("dialog", { name: "Details" })
  await aside.waitFor()
  check(
    "narrow: the Details toggle opens the aside",
    await aside.getByRole("complementary", { name: "Details" }).isVisible(),
  )
  await page.keyboard.press("Escape")
  await aside.waitFor({ state: "hidden", timeout: 2000 }).catch(() => {})
  await page
    .waitForFunction(() => document.activeElement?.closest(".cm-content") !== null, undefined, { timeout: 2000 })
    .catch(() => {})
  check(
    "narrow: Escape closes it, focus back in the editor",
    !(await aside.isVisible()) && (await editorHasFocus(page)),
  )
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  check("narrow: nothing overflows the page", overflow <= 0, `${overflow}px`)
}

async function phone(page, origin) {
  await open(page, origin, 320)
  await page.getByRole("button", { name: "Files", exact: true }).click()
  const drawer = page.getByRole("dialog", { name: "Files" })
  await drawer.waitFor()
  await drawer.getByRole("button", { name: "Goals" }).click()
  await drawer.waitFor({ state: "hidden", timeout: 2000 }).catch(() => {})
  await page
    .waitForFunction(() => document.activeElement?.closest(".cm-content") !== null, undefined, { timeout: 2000 })
    .catch(() => {})
  check("320px: a button in the explorer that opens a note closes the drawer", !(await drawer.isVisible()))
  check(
    "320px: the note opens",
    (await page.getByRole("tab", { name: "Goals" }).getAttribute("aria-selected")) === "true",
  )
  check("320px: focus goes back to the editor", await editorHasFocus(page))
  check(
    "320px: the Files toggle says it's collapsed",
    (await page.getByRole("button", { name: "Files", exact: true }).getAttribute("aria-expanded")) === "false",
  )
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  check("320px: nothing overflows the page", overflow <= 0, `${overflow}px`)
}

async function screenshots(page, origin) {
  if (!shots) return
  for (const scheme of ["light", "dark"]) {
    for (const width of [1440, 900, 390]) {
      const name = (view) => `document-workspace-${String(width)}-${scheme}-${view}.png`
      await open(page, origin, width, scheme)
      await shot(page, name("edit"))
      await page.getByRole("radio", { name: "Read" }).click()
      await shot(page, name("read"))
      await page.getByRole("radio", { name: "Edit" }).click()
      if (width === 390) {
        await page.getByRole("button", { name: "Files", exact: true }).click()
        await page.getByRole("dialog", { name: "Files" }).waitFor()
        await shot(page, name("explorer-drawer"))
        await page.keyboard.press("Escape")
        await page.getByRole("dialog", { name: "Files" }).waitFor({ state: "detached" })
        await page.getByRole("button", { name: "Details", exact: true }).click()
        await page.getByRole("dialog", { name: "Details" }).waitFor()
        await shot(page, name("aside-open"))
        await page.keyboard.press("Escape")
        await page.getByRole("dialog", { name: "Details" }).waitFor({ state: "detached" })
      }
      await page.getByRole("button", { name: "Quick open" }).click()
      await page.getByRole("dialog", { name: "Quick open" }).waitFor()
      await shot(page, name("quick-open"))
      await page.keyboard.press("Escape")
    }
  }
}

await withShowcaseE2E(
  async ({ e2e, origin }) => {
    await e2e.assertFlows([
      { id: "wide", autoReset: false, run: ({ page }) => wide(page, origin) },
      { id: "narrow", autoReset: false, run: ({ page }) => narrow(page, origin) },
      { id: "phone", autoReset: false, run: ({ page }) => phone(page, origin) },
      ...(shots ? [{ id: "screenshots", autoReset: false, run: ({ page }) => screenshots(page, origin) }] : []),
    ])
  },
  { lanes: 3, route: "/?harness=1&demo=document-workspace" },
)

if (failures.length > 0) {
  console.error(`\n${failures.length} document workspace check(s) failed`)
  process.exit(1)
}
