import { withShowcaseE2E } from "./showcase-browser.mjs"

const failures = []

function check(label, ok, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${detail ? `: ${detail}` : ""}`)
  if (!ok) failures.push(label)
}

const editorName = "Release notes"

async function resetDemo(page, harness) {
  await harness.reset({ route: "/?harness=1&demo=markdown" })
  const box = page.getByRole("textbox", { name: editorName }).first()
  await box.waitFor()
  return box
}

async function emptyLineAtEnd(page, harness) {
  const box = await resetDemo(page, harness)
  await box.click()
  await page.keyboard.press("Control+End")
  await page.keyboard.press("Enter")
  return box
}

async function previewHas(page, selector, text) {
  const preview = page.getByLabel("Preview")
  const shown = await preview
    .getByText(text)
    .first()
    .waitFor()
    .then(
      () => true,
      () => false,
    )
  const exactly = new RegExp(`^\\s*${text}\\s*$`)
  if (shown && (await preview.locator(selector).filter({ hasText: exactly }).count()) > 0) return [true]
  const last = await preview.evaluate((element) => element.lastElementChild?.outerHTML)
  const where = shown ? `the preview ends with ${String(last)}` : "the preview never showed it"
  return [false, `${where}; the editor's last line reads "${await lastLineText(page)}"`]
}

async function pressFormat(page, name) {
  const toolbar = page.getByRole("toolbar", { name: "Formatting" }).first()
  const button = toolbar.getByRole("button", { name, exact: true })
  if (await button.count()) return button.click()
  await toolbar.getByRole("button", { name: "More formatting" }).click()
  await page.getByRole("menuitem", { name, exact: true }).click()
}

async function lastLineText(page) {
  return page.evaluate((name) => {
    const content = [...document.querySelectorAll(".cm-content")].find((node) => node.ariaLabel === name)
    const lines = content?.querySelectorAll(".cm-line") ?? []
    return lines[lines.length - 1]?.textContent ?? ""
  }, editorName)
}

const longNote = Array.from({ length: 3000 }, (_, index) =>
  index % 40 === 0
    ? `## Section ${String(index / 40)}`
    : `Line ${String(index)} with **bold** text and a [link](https://example.com).`,
).join("\n")

async function replaceNote(page, harness, text) {
  const box = await resetDemo(page, harness)
  await box.click()
  await page.keyboard.press("Control+a")
  await box.evaluate((content, markdown) => {
    const data = new DataTransfer()
    data.setData("text/plain", markdown)
    content.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }))
  }, text)
  const lastLine = text.split("\n").at(-1)
  const shownBeforeAnyMark = lastLine.split(/[*_`[]/)[0]
  await page.waitForFunction(
    ([name, start]) => {
      const content = [...document.querySelectorAll(".cm-content")].find((node) => node.ariaLabel === name)
      return content?.querySelector(".cm-line:last-child")?.textContent?.startsWith(start) ?? false
    },
    [editorName, shownBeforeAnyMark],
  )
  return box
}

const becomes = (locator, state) =>
  locator.waitFor({ state }).then(
    () => true,
    () => false,
  )

async function caretComesIntoView(page, box, scroll = "any") {
  const content = await box.elementHandle()
  return page
    .waitForFunction(
      ([element, where]) => {
        const viewport = element.closest("[data-slot=markdown-editor-viewport]")
        const bounds = viewport.getBoundingClientRect()
        const caret = getSelection()?.getRangeAt(0).getBoundingClientRect()
        const inView = caret !== undefined && caret.top >= bounds.top - 1 && caret.bottom <= bounds.bottom + 1
        const scrolled = where === "top" ? viewport.scrollTop < 40 : where === "down" ? viewport.scrollTop > 0 : true
        return inView && scrolled
      },
      [content, scroll],
      { polling: "raf" },
    )
    .then(
      () => true,
      () => false,
    )
}

const viewportOf = (box) =>
  box.evaluate((content) => {
    const viewport = content.closest("[data-slot=markdown-editor-viewport]")
    const scroller = content.closest(".cm-scroller")
    const bounds = viewport.getBoundingClientRect()
    const caret = getSelection()?.getRangeAt(0).getBoundingClientRect()
    const scrollbar = viewport.parentElement.querySelector(
      "[data-slot=scroll-area-scrollbar][data-orientation=vertical]",
    )
    return {
      scrollTop: viewport.scrollTop,
      overflows: viewport.scrollHeight > viewport.clientHeight,
      nativeScrollbar: getComputedStyle(viewport).scrollbarWidth !== "none",
      innerScroller:
        getComputedStyle(scroller).overflowY !== "visible" && scroller.scrollHeight > scroller.clientHeight,
      lines: content.querySelectorAll(".cm-line").length,
      caretVisible: caret !== undefined && caret.top >= bounds.top - 1 && caret.bottom <= bounds.bottom + 1,
      scrollbarShown: scrollbar?.hasAttribute("data-visible") ?? false,
    }
  })

async function scrolling(page, harness) {
  const box = await replaceNote(page, harness, longNote)
  const view = await viewportOf(box)
  check("long note: the editor's ScrollArea viewport scrolls", view.overflows && !view.innerScroller)
  check("long note: no platform scrollbar, ours shows", !view.nativeScrollbar && view.scrollbarShown)
  check("long note: CodeMirror renders only the lines in view", view.lines < 200, `${String(view.lines)} of 3000`)
  check("long note: the pasted end is in view", await caretComesIntoView(page, box, "down"))

  await page.keyboard.press("Control+Home")
  const atStart = await caretComesIntoView(page, box, "top")
  check("Ctrl+Home scrolls back to the start", atStart, `${String((await viewportOf(box)).scrollTop)}px`)
  for (let step = 0; step < 60; step++) await page.keyboard.press("ArrowDown")
  await page.keyboard.type(" typed")
  check("arrow keys and typing keep the caret in view", await caretComesIntoView(page, box, "down"))
  await page.keyboard.press("PageDown")
  check("PageDown keeps the caret in view", await caretComesIntoView(page, box))

  const viewport = page.locator("[data-slot=markdown-editor-viewport]").first()
  const bounds = await viewport.boundingBox()
  await page.mouse.move(bounds.x + 60, bounds.y + 40)
  await page.mouse.wheel(0, 3000)
  const lineInView = () =>
    viewport.evaluate((element) => {
      const { left, top } = element.getBoundingClientRect()
      return document.elementFromPoint(left + 40, top + 40)?.closest(".cm-line")?.textContent ?? ""
    })
  await page
    .waitForFunction(
      (element) => {
        const { left, top } = element.getBoundingClientRect()
        const text = document.elementFromPoint(left + 40, top + 40)?.closest(".cm-line")?.textContent ?? ""
        return element.scrollTop > 0 && /^Line \d+/.test(text)
      },
      await viewport.elementHandle(),
      { polling: "raf" },
    )
    .catch(() => {})
  const line = await lineInView()
  check("the wheel scrolls to lines CodeMirror then renders", /^Line \d+/.test(line), line)

  const before = await viewport.evaluate((element) => element.scrollTop)
  await page.mouse.move(bounds.x + 60, bounds.y + 40)
  await page.mouse.down()
  await page.mouse.move(bounds.x + 60, bounds.y + bounds.height + 40, { steps: 5 })
  await page
    .waitForFunction((from) => document.querySelector("[data-slot=markdown-editor-viewport]").scrollTop > from, before)
    .catch(() => {})
  await page.mouse.up()
  const after = await viewport.evaluate((element) => element.scrollTop)
  check("a selection dragged past the bottom scrolls the view", after > before, `${String(before)} → ${String(after)}`)

  await replaceNote(page, harness, "Short")
  await page.locator("body").click({ position: { x: 1, y: 1 } })
  await viewport.scrollIntoViewIfNeeded()
  const empty = await viewport.boundingBox()
  await page.mouse.click(empty.x + empty.width / 2, empty.y + empty.height - 20)
  check(
    "a press below a short note focuses the editor",
    await page.evaluate(() => document.activeElement?.closest(".cm-content") !== null),
  )
}

await withShowcaseE2E(
  async ({ e2e }) => {
    await e2e.assertFlows([
      {
        id: "scrolling",
        autoReset: false,
        async run({ page, harness }) {
          await scrolling(page, harness)
        },
      },
      {
        id: "toolbar-formats",
        autoReset: false,
        async run({ page, harness }) {
          for (const [button, selector] of [
            ["Quote", "blockquote p, blockquote"],
            ["Bulleted list", "ul li"],
            ["Numbered list", "ol li"],
            ["Task list", "[data-slot=markdown-view-task] span"],
          ]) {
            await emptyLineAtEnd(page, harness)
            await pressFormat(page, button)
            await page.keyboard.type("Hola")
            check(
              `toolbar ${button} on an empty line: typing lands after the marker`,
              ...(await previewHas(page, selector, "Hola")),
            )
          }

          await emptyLineAtEnd(page, harness)
          await page.getByRole("button", { name: "Text style" }).first().click()
          await page.getByRole("menuitemradio", { name: "Heading 2" }).click()
          await page.keyboard.type("Hola")
          check(
            "text style Heading 2 on an empty line: typing lands after the #",
            ...(await previewHas(page, "h2", "Hola")),
          )

          await emptyLineAtEnd(page, harness)
          await page.keyboard.press("Enter")
          await page.keyboard.press("ArrowUp")
          await pressFormat(page, "Quote")
          await page.keyboard.type("Hola")
          check(
            "a line command mid-document, at the line start",
            ...(await previewHas(page, "blockquote p, blockquote", "Hola")),
          )
        },
      },
      {
        id: "slash-commands",
        autoReset: false,
        async run({ page, harness }) {
          for (const [query, selector, wait] of [
            ["/head", "h1", true],
            ["/quote", "blockquote p, blockquote", true],
            ["/bullet", "ul li", true],
            ["/bullet", "ul li", false],
          ]) {
            await emptyLineAtEnd(page, harness)
            await page.keyboard.type(query)
            if (wait) await page.locator("[data-slot=trigger-menu-content] [role=option]").first().waitFor()
            await page.keyboard.press("Enter")
            await page.keyboard.type("Hola")
            const label = `slash ${query} + Enter${wait ? "" : " at once"}: typing lands after the marker`
            check(label, ...(await previewHas(page, selector, "Hola")))
          }
        },
      },
      {
        id: "slash-empty-state",
        autoReset: false,
        async run({ page, harness }) {
          await emptyLineAtEnd(page, harness)
          const menu = page.locator("[data-slot=trigger-menu-content]")
          await page.keyboard.type("/x?y)")
          const empty = page.locator("[data-slot=trigger-menu-empty][data-empty]")
          check(
            "slash menu: open with its empty state on /x?y)",
            (await becomes(menu, "visible")) && (await becomes(empty, "visible")),
          )
          check("slash menu: the empty state says so", (await empty.textContent()) === "No matches")
          await page.keyboard.press("Escape")
          check(
            "slash menu: Escape closes it and keeps the text",
            (await becomes(menu, "hidden")) && (await lastLineText(page)) === "/x?y)",
          )

          await page.keyboard.type(" /zz")
          check("slash menu: a new / opens it again", await becomes(empty, "visible"))
          await page.keyboard.type(" ")
          check("slash menu: a space closes it", await becomes(menu, "hidden"))
        },
      },
    ])
  },
  { lanes: 4, route: "/?harness=1&demo=markdown" },
)

if (failures.length > 0) {
  console.error(`\n${failures.length} markdown check(s) failed`)
  process.exit(1)
}
