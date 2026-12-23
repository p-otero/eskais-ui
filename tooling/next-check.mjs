// Spec: App SDK on the Next.js App Router, end to end. Builds apps/next-example with `next build`, serves it with
// `next start` and drives it in Chrome: server-rendered screens, hydration without errors or a loading flash, real
// path navigation, back and forward, a reload on a deep link, a save through the route handlers, and 404s.
import { spawn, spawnSync } from "node:child_process"
import { createServer } from "node:net"
import { resolve } from "node:path"

import { chromium } from "playwright"

import { instrumented } from "./showcase-browser.mjs"

const app = resolve(import.meta.dirname, "..", "apps", "next-example")
const skipBuild = process.argv.includes("--no-build")
const failures = []

function check(label, ok, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${detail ? `: ${detail}` : ""}`)
  if (!ok) failures.push(label)
}

async function freePort() {
  const server = createServer()
  await new Promise((ready) => server.listen(0, "127.0.0.1", ready))
  const { port } = server.address()
  await new Promise((closed) => server.close(closed))
  return port
}

function next(args, options = {}) {
  return spawn("npx", ["next", ...args], {
    cwd: app,
    shell: process.platform === "win32",
    detached: process.platform !== "win32",
    ...options,
  })
}

function stop(child) {
  // Workaround: npx starts Next as a grandchild that keeps our pipes open, so kill the whole tree or Node never exits.
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"])
  else process.kill(-child.pid, "SIGTERM")
}

if (!skipBuild) {
  console.log("$ next build")
  const build = next(["build"], {
    stdio: "inherit",
    env: { ...process.env, NEXT_PUBLIC_E2E_HARNESS: "1" },
  })
  const code = await new Promise((done) => build.on("exit", done))
  if (code !== 0) throw new Error(`next build exited ${String(code)}`)
}

const port = await freePort()
const origin = `http://localhost:${String(port)}`
const server = next(["start", "--port", String(port)], { stdio: ["ignore", "pipe", "inherit"] })
await new Promise((ready) => server.stdout.on("data", (chunk) => String(chunk).includes("Ready") && ready()))

const browser = instrumented(await chromium.launch({ channel: "chrome" }))
const errors = []

// Spec: the 404 pages, and the breadcrumb on the missing record's 404 asking for its title. A sign-in with an unknown
// email answers 422.
const expected404 = new Set(["/customers/99999", "/nowhere/at/all", "/api/customers/99999"])

function watch(page) {
  page.setDefaultTimeout(10_000)
  page.on("console", (message) => {
    if (message.type() !== "error") return
    const where = message.location().url
    if (message.text().includes("404") && expected404.has(new URL(where || page.url()).pathname)) return
    if (message.text().includes("422") && new URL(where || page.url()).pathname === "/api/session") return
    errors.push(`${where || page.url()}: ${message.text()}`)
  })
  page.on("pageerror", (error) => errors.push(`${page.url()}: ${error.message}`))
}

// Spec: the App SDK requests the browser makes, so a hydrated screen can be shown to have asked for nothing.
function apiCalls(page) {
  const calls = []
  page.on("request", (request) => {
    const url = new URL(request.url())
    if (url.pathname.startsWith("/api/")) calls.push(`${request.method()} ${url.pathname}${url.search}`)
  })
  return calls
}

// Spec: the backend owns the session behind an httpOnly cookie; account 1 is the admin (`src/admin/session-backend.ts`).
const signIn = (context) => context.addCookies([{ name: "backoffice-session", value: "1", url: origin }])

// Spec: signed out and without a language cookie the app follows `Accept-Language`; these pages are read in Spanish.
const spanish = "es-ES"

// Spec: runs in the page before its scripts. The server's HTML has the list's tools; hydration keeps them, with none
// missing for a frame and no stand-in place for one, until each module is here.
const watchTools = () => {
  const seen = { fewest: Infinity, most: 0, places: 0 }
  window.nextCheckTools = seen
  new MutationObserver(() => {
    const toolbar = document.querySelector("[data-slot=server-data-table-toolbar]")
    if (document.readyState === "loading" || toolbar === null) return
    const buttons = toolbar.querySelectorAll("button").length
    seen.fewest = Math.min(seen.fewest, buttons)
    seen.most = Math.max(seen.most, buttons)
    seen.places += toolbar.querySelectorAll("[data-slot$=-place]").length
  }).observe(document, { subtree: true, childList: true, attributes: true })
}

const marker = (page) => page.evaluate(() => window.nextCheckMarker === true)

// Spec: `AppTestHarness` puts its handle here once the page has hydrated.
const harnessKey = "__eskaisTestHarness"

async function settled(page) {
  await page.waitForFunction((key) => window[key] !== undefined, harnessKey)
  await page.evaluate(async (key) => {
    await window[key].settled()
    await document.fonts?.ready
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
  }, harnessKey)
}

// Spec: the shell keeps the live order stream (`/api/live/orders`) open; the check reads the pages with one that opens
// and says nothing. One that never opens keeps `settled` waiting for it.
const withoutLiveStream = (context) =>
  context.addInitScript(() => {
    window.EventSource = class extends EventTarget {
      constructor() {
        super()
        setTimeout(() => this.dispatchEvent(new Event("open")))
      }
      close() {}
    }
  })

try {
  // Spec: `/api/backend-calls` is a process-global counter on the server, so these assertions run before concurrent
  // traffic hits `/orders` or `/customers`.
  const plain = await browser.newContext({
    javaScriptEnabled: false,
    locale: spanish,
    viewport: { width: 1280, height: 900 },
  })
  await signIn(plain)
  const html = await plain.newPage()
  watch(html)

  const backendCalls = async () => await (await fetch(`${origin}/api/backend-calls`)).json()
  await fetch(`${origin}/api/backend-calls`, { method: "DELETE" })
  await html.goto(`${origin}/orders`)
  const orderTable = html.getByRole("table", { name: "Pedidos" })
  const customerLinks = await orderTable.locator('a[href^="/customers/"]').count()
  const countries = await orderTable.getByText(/^(España|Francia|Portugal|Alemania|Italia)$/u).count()
  check(
    "the order's related columns render on the server: the customer's link and country",
    customerLinks > 5 && countries > 5,
    `${String(customerLinks)} links, ${String(countries)} countries`,
  )
  const listCalls = await backendCalls()
  check(
    "the server reads each relation once for the page, never once per row",
    listCalls["orders.list"] === 1 && listCalls["customers.getMany"] === 1 && (listCalls["customers.get"] ?? 0) === 0,
    JSON.stringify(listCalls),
  )
  await fetch(`${origin}/api/backend-calls`, { method: "DELETE" })
  await html.goto(`${origin}/customers`)
  const customerCalls = await backendCalls()
  check(
    "the customers' countries are read once for the page too",
    customerCalls["customers.list"] === 1 &&
      customerCalls["countries.getMany"] === 1 &&
      (customerCalls["countries.get"] ?? 0) === 0,
    JSON.stringify(customerCalls),
  )
  await fetch(`${origin}/api/backend-calls`, { method: "DELETE" })
  await html.goto(`${origin}/customers/3/orders`)
  const tabRows = await html.getByRole("table", { name: "Pedidos" }).getByRole("row").count()
  check("a hasMany section's path server-renders it with its records", tabRows > 1, `${String(tabRows)} rows`)
  const tabCalls = await backendCalls()
  check("the tab's page reads its records in one list", tabCalls["orders.list"] === 1, JSON.stringify(tabCalls))
  check("Spanish is the default language", (await html.getAttribute("html", "lang")) === "es")

  await html.goto(`${origin}/customers/3`)
  const name = ((await html.getByRole("heading", { level: 1 }).textContent()) ?? "").trim()
  check("a record's page is in the server's HTML", name !== "" && name !== "3", name)
  check("its title comes from generateMetadata", (await html.title()) === `${name} · Backoffice`, await html.title())

  // Perf: the remaining browser contexts are mutually isolated (cookies are per-context and only admin mutates
  // customer 5), so they run concurrently.
  await Promise.all([
    (async () => {
      try {
        await html.goto(`${origin}/customers`)
        const rows = await html.getByRole("table", { name: "Clientes" }).getByRole("row").count()
        check("the list is in the server's HTML, rows and all", rows > 20, `${String(rows)} rows`)
        await html.goto(`${origin}/customers?status=blocked`)
        const pills = await html.locator("table [data-slot=status-pill]").allTextContents()
        check(
          "a filter in the URL reaches the server render",
          pills.length > 0 && pills.every((text) => text === "Bloqueado"),
          pills.slice(0, 3).join(", "),
        )
        await html.goto(`${origin}/customers/3/edit`)
        const field = await html.getByRole("textbox", { name: "Nombre" }).inputValue()
        check("the edit form renders on the server with the record", field === name, field)
        const signedOut = await html.goto(`${origin}/signed-out`)
        check(
          "a server component renders ButtonLink, which calls the Button's variants on the server",
          signedOut?.status() === 200 && (await html.getByRole("link", { name: "Volver a entrar" }).count()) === 1,
          String(signedOut?.status()),
        )
      } finally {
        await plain.close()
      }
    })(),

    (async () => {
      const english = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1280, height: 900 } })
      try {
        await english.addCookies([{ name: "backoffice-locale", value: "en", url: origin }])
        await signIn(english)
        const inEnglish = await english.newPage()
        watch(inEnglish)
        await inEnglish.goto(`${origin}/customers?status=blocked`)
        const englishRows = await inEnglish.getByRole("table", { name: "Customers" }).getByRole("row").count()
        const englishPills = await inEnglish.locator("table [data-slot=status-pill]").allTextContents()
        check(
          "English renders on the server from the same path: the list, its values and the html lang",
          englishRows > 1 &&
            englishPills.length > 0 &&
            englishPills.every((text) => text === "Blocked") &&
            (await inEnglish.getAttribute("html", "lang")) === "en",
          `${String(englishRows)} rows, ${englishPills.slice(0, 2).join(", ")}`,
        )
        check(
          "the English list's title",
          (await inEnglish.title()) === "Customers · Backoffice",
          await inEnglish.title(),
        )
        await inEnglish.goto(`${origin}/customers/3/edit`)
        check(
          "the English edit form names its fields from the catalog",
          (await inEnglish.getByRole("textbox", { name: "Name" }).count()) === 1,
        )
        await inEnglish.goto(`${origin}/orders/new`)
        check(
          "the English create page",
          (await inEnglish.title()) === "New order · Backoffice",
          await inEnglish.title(),
        )
      } finally {
        await english.close()
      }
    })(),

    (async () => {
      const context = await browser.newContext({ locale: spanish, viewport: { width: 1280, height: 900 } })
      try {
        await withoutLiveStream(context)
        await signIn(context)
        await context.addInitScript(watchTools)
        const page = await context.newPage()
        watch(page)
        await page.goto(`${origin}/customers?status=blocked`)
        await settled(page)
        const { fewest, most, places } = await page.evaluate(() => window.nextCheckTools)
        check(
          "hydration keeps the tools the server drew, with none gone for a moment",
          most > 0 && fewest === most && places === 0,
          `${String(fewest)} to ${String(most)} buttons, ${String(places)} stand-in places`,
        )
      } finally {
        await context.close()
      }
    })(),

    (async () => {
      const context = await browser.newContext({ locale: spanish, viewport: { width: 1280, height: 900 } })
      try {
        await withoutLiveStream(context)
        await signIn(context)
        const page = await context.newPage()
        watch(page)
        const calls = apiCalls(page)
        await page.goto(`${origin}/customers`)
        const table = page.getByRole("table", { name: "Clientes" })
        await table.getByRole("row").nth(5).waitFor()
        await settled(page)
        const lists = calls.filter((call) => call.startsWith("GET /api/customers"))
        check("the hydrated list asks the API for nothing it already has", lists.length === 0, lists.join(", "))
        check(
          "the sidebar marks Clientes current",
          (await page.getByRole("link", { name: "Clientes" }).first().getAttribute("aria-current")) === "page",
        )
        check("the list's title", (await page.title()) === "Clientes · Backoffice", await page.title())

        await page.evaluate(() => {
          window.nextCheckMarker = true
        })
        await page.getByRole("button", { name: "Página siguiente" }).click()
        await page.waitForURL(/[?&]page=2/u)
        check("a page change writes the query, without reloading", await marker(page), page.url())

        await page
          .getByRole("link", { name: /Pedidos/u })
          .first()
          .click()
        await page.waitForURL(`${origin}/orders`)
        await page.getByRole("table", { name: "Pedidos" }).getByRole("row").nth(5).waitFor()
        check("a sidebar link goes to a real path, without reloading", await marker(page), new URL(page.url()).pathname)
        await page.waitForFunction(() => document.title === "Pedidos · Backoffice").catch(() => undefined)
        check("the orders title", (await page.title()) === "Pedidos · Backoffice", await page.title())

        await page.goBack()
        await page.waitForURL(/\/customers\?page=2$/u)
        await table.getByRole("row").nth(5).waitFor()
        check("back returns to the list's page 2", await marker(page), page.url())
        await page.goForward()
        await page.waitForURL(`${origin}/orders`)
        await page.getByRole("table", { name: "Pedidos" }).waitFor()
        check("forward returns to the orders", await marker(page))

        calls.length = 0
        await page.goto(`${origin}/orders`)
        await page.getByRole("table", { name: "Pedidos" }).locator('a[href^="/customers/"]').first().waitFor()
        await settled(page)
        const relationReads = calls.filter((call) => /GET \/api\/(customers|countries)/u.test(call))
        check("the hydrated orders read no related record again", relationReads.length === 0, relationReads.join(", "))
        calls.length = 0
        await page.goto(`${origin}/customers/3/orders`)
        await page.getByRole("table", { name: "Pedidos" }).getByRole("row").nth(1).waitFor()
        await settled(page)
        const recentOrdersFeed = "size=5&"
        const tabReads = calls.filter(
          (call) =>
            call.startsWith("GET /api/orders") && call.includes("customerId=3") && !call.includes(recentOrdersFeed),
        )
        check("the hydrated tab asks the API for nothing it already has", tabReads.length === 0, tabReads.join(", "))

        calls.length = 0
        await page.goto(`${origin}/customers/3`)
        await page.getByRole("heading", { level: 1, name }).waitFor()
        await settled(page)
        const records = calls.filter((call) => call.startsWith("GET /api/customers/3"))
        check(
          "the hydrated record's page asks the API for nothing it already has",
          records.length === 0,
          records.join(", "),
        )
        const repeated = [...new Set(calls.filter((call, index) => calls.indexOf(call) !== index))]
        check("and what its HTML hasn't, once", repeated.length === 0, repeated.join(", "))

        await page.goto(`${origin}/countries`)
        await page.getByRole("table", { name: "Países" }).waitFor()
        await settled(page)
        await page.getByRole("combobox", { name: "Idioma" }).click()
        await page.getByRole("option", { name: "English" }).click()
        await page.getByRole("table", { name: "Countries" }).waitFor()
        check(
          "the language switch renders the page again in English",
          (await page.getByRole("columnheader", { name: /Name/u }).count()) > 0,
        )
        await page.getByRole("combobox", { name: "Role" }).waitFor()
        check("and the server's words and the html lang follow it", (await page.getAttribute("html", "lang")) === "en")
        await page.getByRole("combobox", { name: "Language" }).click()
        await page.getByRole("option", { name: "Español" }).click()
        await page.getByRole("table", { name: "Países" }).waitFor()
        check("and back in Spanish", (await page.getByRole("columnheader", { name: /Nombre/u }).count()) > 0)

        await page.goto(`${origin}/customers/5/edit`)
        const form = page.getByRole("form", { name: /^Editar / })
        await form.waitFor()
        const before = await form.getByRole("textbox", { name: "Nombre" }).inputValue()
        await page.reload()
        await form.waitFor()
        await settled(page)
        check(
          "a reload on a deep link shows the same record",
          (await form.getByRole("textbox", { name: "Nombre" }).inputValue()) === before,
          before,
        )
        const renamed = `${before} (Next)`
        await form.getByRole("textbox", { name: "Nombre" }).fill(renamed)
        const saved = page.waitForResponse((response) => response.url().endsWith("/api/customers/5"))
        await form.getByRole("button", { name: "Guardar cambios" }).click()
        const response = await saved
        check("the save goes through the route handler", response.request().method() === "PATCH" && response.ok())
        await page.waitForURL(`${origin}/customers/5`)
        await page.getByRole("heading", { level: 1, name: renamed }).waitFor()
        check("the record's page shows the saved name", true)

        const missing = await page.goto(`${origin}/customers/99999`)
        check("an unknown id is a 404", missing?.status() === 404, String(missing?.status()))
        await page.getByRole("heading", { name: "No existe" }).waitFor()
        const unknown = await page.goto(`${origin}/nowhere/at/all`)
        check("an unknown path is a 404", unknown?.status() === 404, String(unknown?.status()))
        const root = await page.goto(`${origin}/`)
        check("the root opens the first page", new URL(page.url()).pathname === "/customers" && root?.ok() === true)
      } finally {
        await context.close()
      }
    })(),

    (async () => {
      const viewer = await browser.newContext({ locale: spanish, viewport: { width: 1280, height: 900 } })
      try {
        await withoutLiveStream(viewer)
        await viewer.addCookies([{ name: "backoffice-role", value: "viewer", url: origin }])
        await signIn(viewer)
        const refused = await viewer.request.patch(`${origin}/api/customers/5`, { data: { name: "x" } })
        const problem = await refused.json()
        check(
          "the route handler asks the request's session",
          refused.status() === 403 && problem.detail === "Tu rol solo puede consultar.",
          `${String(refused.status())} ${JSON.stringify(problem)}`,
        )
        const viewerPage = await viewer.newPage()
        await viewerPage.goto(`${origin}/customers`)
        await viewerPage.getByRole("table", { name: "Clientes" }).waitFor()
        check(
          "a viewer's New button is off, from the same permissions as the server",
          (await viewerPage.getByRole("button", { name: "Nuevo cliente" }).getAttribute("aria-disabled")) === "true",
        )
        await viewerPage.goto(`${origin}/settings`)
        await viewerPage.getByRole("heading", { level: 2, name: "No tienes acceso a esta página" }).waitFor()
        check("Settings shows the forbidden page to a role that can't configure", true)
      } finally {
        await viewer.close()
      }
    })(),

    (async () => {
      const visitor = await browser.newContext({ locale: spanish, viewport: { width: 1280, height: 900 } })
      try {
        await withoutLiveStream(visitor)
        const unsigned = await visitor.request.get(`${origin}/api/customers`)
        check("a route handler answers 401 without a session", unsigned.status() === 401, String(unsigned.status()))
        const door = await visitor.newPage()
        watch(door)
        await door.goto(`${origin}/customers/3?tab=orders`)
        const asked = new URL(door.url())
        check(
          "a page without a session redirects to the sign-in page with the page asked for",
          asked.pathname === "/sign-in" && asked.searchParams.get("next") === "/customers/3?tab=orders",
          door.url(),
        )
        await door.goto(`${origin}/nowhere/at/all`)
        const unknownAsked = new URL(door.url())
        check(
          "an unknown path without a session redirects to the sign-in page too",
          unknownAsked.pathname === "/sign-in" && unknownAsked.searchParams.get("next") === "/nowhere/at/all",
          door.url(),
        )
        await door.goto(`${origin}/customers/3?tab=orders`)
        const email = door.getByRole("textbox", { name: "Correo electrónico" })
        await email.fill("nadie@backoffice.example")
        await door.getByRole("button", { name: "Iniciar sesión" }).click()
        await door.getByText("No hay ninguna cuenta con este correo.").waitFor()
        check("an unknown email shows the backend's error on the field, in Spanish", true)
        await email.fill("ana@backoffice.example")
        await door.getByRole("button", { name: "Iniciar sesión" }).click()
        await door.waitForURL((url) => url.pathname === "/customers/3")
        check("signing in goes back to the page asked for", new URL(door.url()).search === "?tab=orders", door.url())
        await door.goto(`${origin}/sign-in?next=//evil.example`)
        check(
          "the sign-in page sends a signed-in person home, never off the site",
          new URL(door.url()).pathname === "/dashboard",
          door.url(),
        )
        const signOut = door.getByRole("button", { name: "Cerrar sesión" })
        await settled(door)
        await signOut.click()
        await door.waitForURL((url) => url.pathname === "/sign-in")
        await door.goto(`${origin}/orders`)
        check("signing out ends the backend's session", new URL(door.url()).pathname === "/sign-in", door.url())
      } finally {
        await visitor.close()
      }
    })(),
  ])
} finally {
  await browser.close()
  stop(server)
  server.stdout.destroy()
}

check("no console or hydration errors", errors.length === 0, errors.join("\n"))

if (failures.length > 0) {
  console.error(`\n${String(failures.length)} Next.js check(s) failed.`)
  process.exit(1)
}
