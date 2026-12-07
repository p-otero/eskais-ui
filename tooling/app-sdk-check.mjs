import { createRequire } from "node:module"

import { withShowcaseDemo } from "./showcase-browser.mjs"

const axePath = createRequire(import.meta.url).resolve("axe-core/axe.min.js")
const failures = []

function check(label, ok, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${detail ? `: ${detail}` : ""}`)
  if (!ok) failures.push(label)
}

async function axe(page) {
  if (!(await page.evaluate(() => "axe" in window))) await page.addScriptTag({ path: axePath })
  return page.evaluate(async () => {
    const { violations } = await window.axe.run(document, { resultTypes: ["violations"] })
    return violations.map((violation) => `${violation.id}: ${violation.nodes.length}`)
  })
}

async function open(page, hash, width = 1280) {
  await page.setViewportSize({ width, height: 900 })
  const origin = new URL(page.url()).origin
  await page.goto(`${origin}/?demo=backoffice${hash}`)
}

await withShowcaseDemo(async (page) => {
  await open(page, "#/customers")
  const table = page.getByRole("table", { name: "Clientes" })
  await table.getByRole("row").nth(5).waitFor()
  check("the customers table loads its first page", (await table.getByRole("row").count()) > 5)
  check(
    "the sidebar marks Clientes current",
    (await page.getByRole("link", { name: "Clientes" }).first().getAttribute("aria-current")) === "page",
  )
  await page
    .getByRole("link", { name: /Pedidos/u })
    .first()
    .waitFor()
  check("the title follows the page", (await page.title()) === "Clientes")
  const violations = await axe(page)
  check("axe finds nothing on the list", violations.length === 0, violations.join(", "))

  await open(page, "#/customers?status=blocked")
  const onlyBlocked = async () => {
    const statuses = await table.locator("[data-slot=status-pill]").allTextContents()
    return statuses.length > 0 && statuses.every((text) => text === "Bloqueado")
  }
  let filtered = false
  for (let attempt = 0; attempt < 50 && !filtered; attempt++) {
    filtered = await onlyBlocked()
    if (!filtered) await page.waitForTimeout(100)
  }
  check("a filter in the URL reaches the server", filtered)

  await open(page, "#/customers/3")
  const heading = page.getByRole("heading", { level: 1 })
  await heading.waitFor()
  const name = (await heading.textContent()) ?? ""
  const crumbs = page.getByRole("navigation", { name: "Migas de pan" })
  await crumbs.getByText(name).waitFor()
  check("the record's page names it in the breadcrumb", (await crumbs.textContent())?.includes("Clientes") === true)
  await page.getByRole("tab", { name: "Pedidos" }).waitFor()
  check("the record's page has its orders tab", true)

  await open(page, "#/customers/3/edit")
  const form = page.getByRole("form", { name: /^Editar / })
  await form.waitFor()
  check("the edit route shows the form with the record", (await form.getByRole("textbox").first().inputValue()) !== "")

  await open(page, "#/orders", 390)
  await page.getByRole("listbox").or(page.getByRole("list")).first().waitFor()
  check("a narrow screen lists orders as cards", (await page.getByRole("table", { name: "Pedidos" }).count()) === 0)

  await open(page, "#/orders-table", 390)
  const narrowTable = page.getByRole("table", { name: "Pedidos" })
  await narrowTable.getByRole("row").nth(3).waitFor()
  await page.waitForFunction(() => !document.querySelector("table[data-slot=table] [data-slot=skeleton]"))
  const fit = await page.evaluate(() => {
    const element = document.querySelector("table[data-slot=table]")
    const viewport = element?.closest("[data-slot=scroll-area-viewport]")
    const before = viewport?.scrollLeft ?? 0
    viewport?.scrollBy({ left: 200 })
    return {
      page: document.documentElement.scrollWidth - window.innerWidth,
      body: document.body.scrollWidth - window.innerWidth,
      inside: viewport ? viewport.scrollWidth - viewport.clientWidth : 0,
      moved: viewport ? viewport.scrollLeft - before : 0,
      right: viewport ? viewport.getBoundingClientRect().right - window.innerWidth : 0,
    }
  })
  check("NarrowLayout.table keeps the table at 390px", (await narrowTable.count()) === 1)
  check("the page doesn't scroll sideways", fit.page <= 0 && fit.body <= 0, JSON.stringify(fit))
  check("the table scrolls sideways inside its own area", fit.inside > 0 && fit.moved > 0, JSON.stringify(fit))
  check("the table's area ends inside the viewport", fit.right <= 0, JSON.stringify(fit))
  const narrowViolations = await axe(page)
  check("axe finds nothing on the narrow table", narrowViolations.length === 0, narrowViolations.join(", "))
})

if (failures.length > 0) {
  console.error(`\n${String(failures.length)} App SDK check(s) failed.`)
  process.exit(1)
}
