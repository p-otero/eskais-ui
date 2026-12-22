import { withShowcaseDemo } from "./showcase-browser.mjs"

const failures = []

function check(label, ok, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${detail ? `: ${detail}` : ""}`)
  if (!ok) failures.push(label)
}

function twoFrames(page) {
  return page.evaluate(
    () =>
      new Promise((done) => {
        requestAnimationFrame(() => requestAnimationFrame(() => done()))
      }),
  )
}

async function load(page, { dir = "ltr" } = {}) {
  await page.goto(`${new URL(page.url()).origin}/?demo=json-editor-check`)
  await page.getByRole("tree", { name: "Order" }).waitFor()
  if (dir === "rtl") await page.evaluate(() => document.documentElement.setAttribute("dir", "rtl"))
  await twoFrames(page)
}

const order = (page) => page.getByRole("region", { name: "Order" })
const orderJson = async (page) =>
  JSON.parse((await page.getByRole("status", { name: "Order JSON" }).textContent()) ?? "null")
const focusedName = (page) =>
  page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.textContent ?? "")
const focusedPath = (page) => page.evaluate(() => document.activeElement?.getAttribute("data-json-path") ?? null)

await withShowcaseDemo(async (page) => {
  await load(page)
  const tree = order(page)
  const loadedBefore = await page.evaluate(() =>
    performance.getEntriesByType("resource").some((entry) => /json-viewer-text|codemirror|lezer/i.test(entry.name)),
  )
  check("CodeMirror isn't loaded before the text mode opens", !loadedBefore)

  await tree.getByRole("treeitem", { name: /^name/ }).click()
  await page.keyboard.press("Enter")
  const field = tree.getByRole("textbox", { name: "Value of $.customer.name" })
  await field.waitFor()
  check("Enter opens a field on the row, focused", (await focusedName(page)) === "Value of $.customer.name")
  const edge = await field.evaluate((element) => {
    const style = getComputedStyle(element)
    const rings = [...style.boxShadow.matchAll(/0px 0px 0px (\d+(?:\.\d+)?)px/g)].map((ring) => Number(ring[1]))
    return { border: Number.parseFloat(style.borderTopWidth), rings: rings.filter((ring) => ring > 0) }
  })
  check(
    "the focused field's edge is one thin line: a 1px border and a 1px ring",
    edge.border === 1 && edge.rings.length === 1 && edge.rings[0] === 1,
    JSON.stringify(edge),
  )
  await page.keyboard.press("ArrowDown")
  await page.keyboard.press("ArrowUp")
  await page.keyboard.type("r")
  check(
    "arrows and letters typed in the field don't move the tree",
    (await focusedName(page)) === "Value of $.customer.name",
  )
  await page.keyboard.press("ControlOrMeta+a")
  await page.keyboard.type("Lucía")
  await page.keyboard.press("Enter")
  await twoFrames(page)
  check("Enter commits the value", (await orderJson(page))?.customer?.name === "Lucía")
  check("focus returns to the row", (await focusedPath(page)) === "$.customer.name", String(await focusedPath(page)))
  check(
    "onValueChange says the path and the operation",
    (await page.getByRole("status", { name: "Last change" }).textContent()) === "set $.customer.name",
  )

  await tree.getByRole("treeitem", { name: /^city/ }).locator('[data-slot="json-viewer-value"]').dblclick()
  const city = tree.getByRole("textbox", { name: "Value of $.customer.city" })
  await city.waitFor()
  await page.keyboard.press("ControlOrMeta+a")
  await page.keyboard.type("Vigo")
  await tree.getByRole("treeitem", { name: /^id/ }).click()
  await twoFrames(page)
  check("a double click edits, and leaving the field commits", (await orderJson(page))?.customer?.city === "Vigo")

  await page.keyboard.press("Enter")
  await page.keyboard.press("ControlOrMeta+a")
  await page.keyboard.type("12x")
  await page.keyboard.press("Enter")
  const alert = tree.getByRole("alert")
  check(
    "a number that doesn't parse keeps the field open and says why",
    (await alert.textContent()) === "Enter a number",
  )
  await page.keyboard.press("Escape")
  await twoFrames(page)
  check("Escape puts the number back", (await orderJson(page))?.id === 1042 && (await focusedPath(page)) === "$.id")

  await tree.getByRole("treeitem", { name: /^0/ }).click()
  await page.keyboard.press("Alt+ArrowDown")
  await twoFrames(page)
  check("Alt+↓ moves an array's item", (await orderJson(page))?.lines?.join() === "cup,tea,pot")
  await page.keyboard.press("Delete")
  await twoFrames(page)
  check("Delete removes the row", (await orderJson(page))?.lines?.join() === "cup,pot")
  await page.keyboard.press("ControlOrMeta+z")
  await page.keyboard.press("ControlOrMeta+z")
  await twoFrames(page)
  check("Ctrl/⌘+Z undoes one change at a time", (await orderJson(page))?.lines?.join() === "tea,cup,pot")

  await tree.getByRole("button", { name: "Add entry" }).hover()
  await tree.getByRole("treeitem", { name: /^paid/ }).click()
  await tree.getByRole("button", { name: "Add entry" }).click()
  const key = tree.getByRole("textbox", { name: /^Key of/ })
  await key.waitFor()
  await page.keyboard.type("zip")
  await page.keyboard.press("Enter")
  await twoFrames(page)
  const keys = Object.keys((await orderJson(page)) ?? {})
  check(
    "Add by pointer inserts a key beside the row, named in place",
    keys.join() === "id,paid,zip,note,customer,lines",
    keys.join(),
  )

  await tree.getByRole("radio", { name: "Text" }).click()
  const editor = tree.locator(".cm-content")
  await editor.waitFor()
  check("the text mode shows the JSON formatted", ((await editor.textContent()) ?? "").includes('"customer": {'))
  await editor.click()
  await page.keyboard.press("ControlOrMeta+End")
  await page.keyboard.press("ArrowUp")
  await page.keyboard.press("End")
  await page.keyboard.type(",")
  const error = tree.locator('[data-slot="json-viewer-text-error"]')
  await page.waitForFunction(
    () => document.querySelector('[data-slot="json-viewer-text-error"]')?.textContent?.includes("line") === true,
  )
  check("a syntax error says its line", ((await error.textContent()) ?? "").includes("line"), await error.textContent())
  check("the line that breaks is marked", (await tree.locator(".cm-line[data-json-error]").count()) === 1)
  await tree.getByRole("radio", { name: "Tree" }).click()
  await twoFrames(page)
  check("the tree waits while the text isn't JSON", (await tree.locator(".cm-content").count()) === 1)
  await editor.click()
  await page.keyboard.press("ControlOrMeta+End")
  await page.keyboard.press("ArrowUp")
  await page.keyboard.press("End")
  await page.keyboard.press("Backspace")
  await page.keyboard.press("ArrowUp")
  await page.keyboard.press("End")
  await page.keyboard.type(', "jar"')
  await page.waitForFunction(() => document.querySelector('[data-slot="json-viewer-text-error"]')?.textContent === "")
  check(
    "text that parses becomes the value",
    (await orderJson(page))?.lines?.at(-1) === "jar",
    JSON.stringify(await orderJson(page)),
  )
  await tree.getByRole("radio", { name: "Tree" }).click()
  await tree.getByRole("tree", { name: "Order" }).waitFor()
  check("the tree comes back once the text parses", (await tree.getByRole("treeitem", { name: /jar/ }).count()) === 1)

  const big = page.getByRole("region", { name: "Big" })
  const first = big.getByRole("treeitem", { name: /^name/ }).first()
  await first.click()
  check("a 5,000-node document renders only the rows in view", (await big.getByRole("treeitem").count()) < 200)
  await page.keyboard.press("Enter")
  await big.getByRole("textbox").waitFor()
  await page.keyboard.press("ControlOrMeta+a")
  await page.keyboard.type("renamed")
  const measured = await page.evaluate(
    () =>
      new Promise((done) => {
        const bigTree = document.querySelector('[role="tree"][aria-label="Big"]')
        const touched = new Set()
        const observer = new MutationObserver((records) => {
          for (const record of records) {
            const node = record.target instanceof Element ? record.target : record.target.parentElement
            const row = node?.closest('[role="treeitem"]')
            if (row) touched.add(row.getAttribute("data-json-path"))
          }
        })
        observer.observe(bigTree, { subtree: true, childList: true, characterData: true, attributes: true })
        const start = performance.now()
        document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))
        requestAnimationFrame(() =>
          setTimeout(() => {
            observer.disconnect()
            done({ ms: performance.now() - start, touched: [...touched] })
          }),
        )
      }),
  )
  check(
    "editing one value of 5,000 nodes changes only that row and its parent",
    measured.touched.length <= 2,
    `${measured.touched.join(", ")}; ${measured.ms.toFixed(1)} ms to paint`,
  )

  await load(page, { dir: "rtl" })
  const rtl = order(page)
  const row = rtl.getByRole("treeitem", { name: /^name/ })
  const keyBox = await row.locator('[data-slot="json-viewer-key"]').boundingBox()
  const valueBox = await row.locator('[data-slot="json-viewer-value"]').boundingBox()
  check("right to left: the key sits right of its value", keyBox.x > valueBox.x)
  await row.click()
  await page.keyboard.press("Enter")
  const rtlField = rtl.getByRole("textbox", { name: "Value of $.customer.name" })
  await rtlField.waitFor()
  const fieldBox = await rtlField.boundingBox()
  check("right to left: the field takes the value's place", fieldBox.x + fieldBox.width <= keyBox.x + 1)
  await page.keyboard.press("Escape")
})

await withShowcaseDemo(
  async (page) => {
    await load(page)
    const tree = order(page)
    const row = tree.getByRole("treeitem", { name: /^name/ })
    const height = (await row.locator("> *").first().boundingBox()).height
    check("touch: a row is 44px tall", height >= 44, `${height}px`)
    await row.tap()
    await row.dblclick()
    const field = tree.getByRole("textbox", { name: "Value of $.customer.name" })
    await field.waitFor()
    const size = await field.evaluate((element) => Number.parseFloat(getComputedStyle(element).fontSize))
    check("touch: the field's text is 16px, so iOS doesn't zoom", size >= 16, `${size}px`)
    const buttons = await tree.getByRole("toolbar", { name: "Edit JSON" }).getByRole("button").all()
    const small = []
    for (const button of buttons) {
      // oxlint-disable-next-line no-await-in-loop -- each button is measured in turn
      const target = await button.evaluate((element) => {
        const before = getComputedStyle(element, "::before")
        return Math.min(Number.parseFloat(before.width) || 0, Number.parseFloat(before.height) || 0)
      })
      if (target < 44) small.push(target)
    }
    check("touch: every edit button reaches 44px", small.length === 0, small.join(", "))
  },
  { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 },
)

if (failures.length > 0) {
  console.error(`\n${String(failures.length)} JSON editor check(s) failed`)
  process.exit(1)
}
