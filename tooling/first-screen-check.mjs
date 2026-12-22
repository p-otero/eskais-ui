import { withShowcaseDemo } from "./showcase-browser.mjs"

const failures = []
let checked = 0
function check(name, ok, detail = "") {
  checked += 1
  if (!ok) failures.push(name)
  if (!ok) console.log(`FAIL ${name}${detail ? ` — ${detail}` : ""}`)
}

const lazyTools =
  /assets\/(?:resource-(?:saved-views|filters|column-menu|export-menu|page-scopes|cell-edit)|filter-(?:chips|fields)|sidebar-(?:drawer|brand-menu)|mobile-nav)-.*\.js/

const devices = [
  { name: "1100px", context: { viewport: { width: 1100, height: 900 } } },
  { name: "768px", context: { viewport: { width: 768, height: 900 } } },
  { name: "390px", context: { viewport: { width: 390, height: 844 } } },
  { name: "390px touch", context: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } },
]

const screens = ["/orders-table", "/orders-table?status=pending", "/orders-board", "/customers", "/orders"]

const parts = [
  "page-header",
  "server-data-table-toolbar",
  "resource-board-toolbar",
  "data-table",
  "table-row",
  "board-transfer",
  "list-item",
  "topbar",
]

const data = "[data-slot=board-transfer-card], [data-slot=row-navigation-row], [data-slot=list-item]"

function boxes(page) {
  return page.evaluate((slots) => {
    const found = {}
    for (const slot of slots)
      for (const [index, element] of [...document.querySelectorAll(`[data-slot=${slot}]`)].slice(0, 6).entries()) {
        const { top, height } = element.getBoundingClientRect()
        found[`${slot} ${String(index)}`] = `${String(Math.round(top))}+${String(Math.round(height))}`
      }
    return found
  }, parts)
}

// Spec: a module's fetch, its evaluation and React's commit each end in a later task, so three frames in a row with no
// change to the page say it stands still.
function still(page) {
  return page.evaluate(
    () =>
      new Promise((done) => {
        let frames = 0
        const observer = new MutationObserver(() => {
          frames = 0
        })
        observer.observe(document.body, { subtree: true, childList: true, attributes: true })
        const tick = () => {
          frames += 1
          if (frames < 12) requestAnimationFrame(tick)
          else {
            observer.disconnect()
            done(undefined)
          }
        }
        requestAnimationFrame(tick)
      }),
  )
}

async function openWithoutTools(context, origin, path, density) {
  const page = await context.newPage()
  const gate = Promise.withResolvers()
  let held = 0
  await page.route(lazyTools, async (route) => {
    held += 1
    await gate.promise
    await route.continue()
  })
  await page.goto(`${origin}/?demo=backoffice#${path}`)
  await page.locator("[data-slot=page-header]").first().waitFor()
  await page.locator(data).first().waitFor()
  await page.evaluate((value) => {
    if (value === "compact") document.documentElement.dataset.density = value
  }, density)
  await still(page)
  const arrive = async () => {
    const loaded = page.waitForLoadState("load")
    gate.resolve()
    await loaded
    await page.waitForFunction(
      () => document.querySelector("[data-slot=filter-chips-place], [data-slot=resource-filters-place]") === null,
    )
    await still(page)
  }
  return { page, arrive, held: () => held }
}

await withShowcaseDemo(async (first) => {
  const { origin } = new URL(first.url())
  const browser = first.context().browser()
  await Promise.all(
    devices.map(async ({ name, context: options }) => {
      const context = await browser.newContext(options)
      for (const density of ["default", "compact"])
        // oxlint-disable-next-line no-await-in-loop -- a density's pages load together, and the next once they closed
        await Promise.all(
          screens.map(async (path) => {
            const tag = `${path} at ${name}, ${density}`
            const { page, arrive, held } = await openWithoutTools(context, origin, path, density)
            check(`${tag}: some tool was held`, held() > 0)
            const before = await boxes(page)
            await arrive()
            const after = await boxes(page)
            const moved = Object.keys(before).filter((part) => part in after && before[part] !== after[part])
            check(
              `${tag}: nothing moves or grows as its tools arrive`,
              moved.length === 0,
              moved.map((part) => `${part} ${before[part]} → ${after[part]}`).join(", "),
            )
            await page.close()
          }),
        )
      await context.close()
    }),
  )

  const context = await browser.newContext(devices[0].context)
  const { page, arrive } = await openWithoutTools(context, origin, "/orders-table", "default")
  const columns = page.getByRole("button", { name: "Columnas" })
  await columns.focus()
  await arrive()
  check(
    "a tool that arrives under the focus keeps it",
    await columns.evaluate((button) => button === document.activeElement),
  )
  await page.keyboard.press("Enter")
  await page.getByRole("menu").waitFor()
  check("and its press opens it", await page.getByRole("menuitemcheckbox").first().isVisible())
  await context.close()
})

console.log(`${String(checked - failures.length)} of ${String(checked)} first-screen checks passed`)
if (failures.length > 0) process.exitCode = 1
