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

const focused = (page) =>
  page.evaluate(() => {
    const element = document.activeElement
    return { slot: element?.getAttribute("data-slot") ?? "", text: element?.textContent?.trim() ?? "" }
  })

async function chooseInCell(page, row, { name, opens, keys }) {
  const widths = () =>
    page.evaluate(() =>
      [...document.querySelectorAll("table[data-slot=table] > thead th")].map((cell) =>
        Math.round(cell.getBoundingClientRect().width),
      ),
    )
  const cell = row.getByRole("button", { name })
  await cell.focus()
  const rest = { text: (await focused(page)).text, widths: await widths() }
  await page.keyboard.press("Enter")
  await page.waitForFunction((slot) => document.activeElement?.getAttribute("data-slot") === slot, opens)
  check(
    `${name.source} opens its editor with the focus in it, and no column moves`,
    String(await widths()) === String(rest.widths),
  )
  if (opens === "combobox-input") await page.locator("[data-slot=combobox-item]").first().waitFor()
  for (const key of keys) await page.keyboard.press(key)
  await page.waitForFunction(
    (text) =>
      document.activeElement?.closest("[data-slot=resource-cell-choice]") !== null &&
      document.activeElement?.textContent?.trim() !== text,
    rest.text,
  )
  check(
    `${name.source} saves the choice and takes the focus back`,
    true,
    `${rest.text} to ${(await focused(page)).text}`,
  )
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
  const filtered = await page
    .waitForFunction(
      () => {
        const pills = [...document.querySelectorAll('table[aria-label="Clientes"] [data-slot=status-pill]')]
        return pills.length > 0 && pills.every((el) => el.textContent === "Bloqueado")
      },
      undefined,
      { timeout: 5000 },
    )
    .then(
      () => true,
      () => false,
    )
  check("a filter in the URL reaches the server", filtered)

  await open(page, "#/customers/3")
  const heading = page.getByRole("heading", { level: 1 })
  await heading.waitFor()
  const name = (await heading.textContent()) ?? ""
  const crumbs = page.getByRole("navigation", { name: "Migas de pan" })
  await crumbs.getByRole("link", { name: "Clientes" }).waitFor()
  check(
    "the record's breadcrumb leads to the list and leaves the name to the heading",
    !(await crumbs.textContent())?.includes(name),
  )
  await page.getByRole("table", { name: "Pedidos" }).waitFor()
  check("the record's page has its orders", true)

  await open(page, "#/customers/3/edit")
  const form = page.getByRole("form", { name: /^Editar / })
  await form.waitFor()
  await crumbs.getByRole("link", { name }).waitFor()
  check("the edit route shows the form with the record", (await form.getByRole("textbox").first().inputValue()) !== "")

  await open(page, "#/orders-table")
  const orders = page.getByRole("table", { name: "Pedidos" })
  const order = orders.getByRole("row").nth(2)
  await order.waitFor()
  await chooseInCell(page, order, {
    name: /Cliente/u,
    opens: "combobox-input",
    keys: ["ArrowDown", "ArrowDown", "Enter"],
  })
  await chooseInCell(page, order, { name: /Estado/u, opens: "select-item", keys: ["ArrowDown", "Enter"] })
  await chooseInCell(page, order, { name: /Entrega/u, opens: "calendar-day", keys: ["ArrowDown", "Enter"] })

  await open(page, "#/orders-board")
  const board = page.getByRole("region", { name: "Tablero de pedidos" })
  const handle = board.locator("[data-slot=board-transfer-handle]").first()
  await handle.waitFor()
  check("the board has the table's search and filters", (await page.getByRole("search").count()) === 1)
  const column = (title) => board.getByRole("list", { name: title }).locator("[data-slot=board-transfer-card]")
  const counts = { from: await column("Pendiente").count(), to: await column("Pagado").count() }
  await handle.focus()
  for (const key of ["Space", "ArrowRight", "Space"]) {
    await page.keyboard.press(key)
    await page.evaluate(
      () =>
        new Promise((done) => {
          requestAnimationFrame(() => requestAnimationFrame(() => done()))
        }),
    )
  }
  await column("Pagado").nth(counts.to).waitFor()
  check(
    "a card moves to the next column by keyboard",
    (await column("Pendiente").count()) === counts.from - 1 && (await column("Pagado").count()) === counts.to + 1,
  )
  const boardViolations = await axe(page)
  check("axe finds nothing on the board", boardViolations.length === 0, boardViolations.join(", "))

  await page.keyboard.press("Control+k")
  const palette = page.getByRole("dialog", { name: "Paleta de comandos" })
  await palette.waitFor()
  check("Ctrl+K opens one palette", (await page.getByRole("dialog").count()) === 1)
  await page.keyboard.type("clientes")
  await palette.getByRole("option", { name: "Clientes" }).first().waitFor()
  await page.keyboard.press("Enter")
  await table.getByRole("row").nth(5).waitFor()
  check("the palette goes to the page it found", (await page.title()) === "Clientes")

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
