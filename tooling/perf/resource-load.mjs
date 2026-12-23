// Perf: what an App SDK screen costs before its first paint, in a Vite app of its own (`resource-app`) over an HTTP
// backend, gzipped, each load with a cold cache. `--build=<label>` builds the current source; then
// `node tooling/perf/resource-load.mjs before after` compares builds, alternating them.
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { spawnSync } from "node:child_process"
import { existsSync } from "node:fs"
import { createSecureServer } from "node:http2"
import { extname, join, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { gzipSync } from "node:zlib"

import { launch, openPage } from "./browser.mjs"
import { percentile } from "./interactions.mjs"
import { networks, round } from "./vitals-core.mjs"

const here = import.meta.dirname
const root = resolve(here, "..", "..")
const buildDir = (label) => resolve(here, ".builds", `resource-app@${label}`)

function option(name, fallback) {
  const flag = process.argv.find((arg) => arg.startsWith(`--${name}=`))
  return flag ? flag.slice(name.length + 3) : fallback
}

async function buildApp(label, extraPlugins = []) {
  const require = createRequire(resolve(root, "apps", "showcase", "package.json"))
  const load = async (name) => import(pathToFileURL(require.resolve(name)).href)
  const [{ build }, { default: react }, { default: tailwindcss }] = await Promise.all(
    ["vite", "@vitejs/plugin-react", "@tailwindcss/vite"].map(load),
  )
  const from = (path) => `${resolve(root, path).replaceAll("\\", "/")}/$1`
  const sdk = (path) => resolve(root, "packages", "app-sdk", "src", path)
  await build({
    configFile: false,
    logLevel: "warn",
    root: resolve(here, "resource-app"),
    base: "/",
    plugins: [react(), tailwindcss(), ...extraPlugins],
    resolve: {
      alias: [
        { find: /^@\/components\/ui\/(.*)$/, replacement: from("registry/ui") },
        { find: /^@\/lib\/(.*)$/, replacement: from("registry/lib") },
        { find: /^@eskais\/app-sdk\/locales\/(.+)$/, replacement: from("packages/app-sdk/locales") },
        { find: /^@eskais\/app-sdk$/, replacement: sdk("index.ts") },
        { find: /^@eskais\/app-sdk\/react$/, replacement: sdk("react/index.ts") },
        { find: /^@eskais\/app-sdk\/(\w+)\/react$/, replacement: from("packages/app-sdk/src/react/entry") },
        { find: /^@eskais\/app-sdk\/(\w+)$/, replacement: from("packages/app-sdk/src/entry") },
      ],
    },
    build: { outDir: buildDir(label), emptyOutDir: true, chunkSizeWarningLimit: 5000 },
  })
}

const statuses = ["pending", "paid", "shipped", "cancelled"]
const customers = Array.from({ length: 40 }, (_, index) => ({
  id: index + 1,
  name: `Customer ${String(index + 1)}`,
  email: `customer${String(index + 1)}@example.com`,
}))
const orders = Array.from({ length: 300 }, (_, index) => ({
  id: index + 1,
  number: `PO-${String(1001 + index)}`,
  customerId: (index % 40) + 1,
  status: statuses[index % 4],
  total: 40 + ((index * 37) % 900),
  deliverOn: `2026-0${String((index % 9) + 1)}-1${String(index % 9)}`,
  notes: "",
  gift: index % 5 === 0,
}))

function answer(url) {
  const [, , name, id] = url.pathname.split("/")
  const rows = { orders, customers }[name]
  if (rows === undefined) return undefined
  if (id !== undefined) return rows.find((row) => String(row.id) === id)
  const ids = url.searchParams.get("ids")?.split(",") ?? url.searchParams.getAll("id")
  if (ids.length > 0) return { items: rows.filter((row) => ids.includes(String(row.id))), total: ids.length }
  const items = rows.slice(0, Number(url.searchParams.get("size") ?? 20))
  if (url.searchParams.get("include") !== "customer") return { items, total: rows.length }
  return { items: items.map((row) => ({ ...row, customer: customers[row.customerId - 1] })), total: rows.length }
}

const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css" }

// Spec: browsers speak HTTP/2 over TLS alone, so the server needs a certificate, made once with OpenSSL.
async function certificate() {
  const [key, cert] = ["key.pem", "cert.pem"].map((name) => resolve(here, ".builds", `localhost-${name}`))
  if (!existsSync(cert)) {
    await mkdir(resolve(here, ".builds"), { recursive: true })
    const args = ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "3650", "-subj", "/CN=localhost"]
    const made = spawnSync("openssl", [...args, "-keyout", key, "-out", cert], { encoding: "utf8" })
    if (made.status !== 0) throw new Error(`openssl made no certificate\n${made.stderr ?? made.error?.message ?? ""}`)
  }
  return { key: await readFile(key), cert: await readFile(cert) }
}

// Spec: over HTTP/2, as hosts serve an app; HTTP/1.1 asks for six files at a time, which charges a split app a round
// trip for every six.
/** The app and its backend, as a CDN serves one: gzipped once, every path without a file answered with `index.html`. */
async function serveApp(dir) {
  const files = new Map()
  for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue
    const path = join(entry.parentPath, entry.name)
    const name = path.slice(dir.length).replaceAll("\\", "/")
    files.set(name, { type: types[extname(name)] ?? "application/octet-stream", body: gzipSync(await readFile(path)) })
  }
  const server = createSecureServer({ ...(await certificate()), allowHTTP1: true }, (request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost")
    if (url.pathname.startsWith("/api/")) {
      const body = answer(url)
      response.writeHead(body === undefined ? 404 : 200, { "content-type": "application/json" })
      response.end(JSON.stringify(body ?? {}))
      return
    }
    const file = files.get(url.pathname) ?? files.get("/index.html")
    response.writeHead(200, {
      "content-type": file.type,
      "content-encoding": "gzip",
      "cache-control": "max-age=31536000, immutable",
    })
    response.end(file.body)
  })
  await new Promise((ready) => server.listen(0, "127.0.0.1", ready))
  return {
    origin: `https://localhost:${String(server.address().port)}`,
    close: () => {
      server.close()
    },
  }
}

// Spec: when `selector` first matches something laid out, as the paint after it: a frame, then a task.
const observe = (ready) => {
  const marks = { fcp: null, ready: null, blocked: 0, shift: 0, longest: 0 }
  globalThis.resourceLoad = marks
  // oxlint-disable-next-line unicorn/consistent-function-scoping -- runs in the page through addInitScript, which serializes this function alone
  const afterPaint = (done) => {
    requestAnimationFrame(() => {
      const channel = new MessageChannel()
      channel.port1.addEventListener("message", () => done(performance.now()))
      channel.port1.start()
      channel.port2.postMessage(undefined)
    })
  }
  // oxlint-disable-next-line unicorn/consistent-function-scoping -- serialized with `observe`, like `afterPaint`
  const laidOut = (selector) => {
    const found = document.querySelector(selector)
    return found !== null && found.getClientRects().length > 0
  }
  globalThis.whenPainted = (selector) =>
    new Promise((resolveWhen) => {
      const settle = () => afterPaint(resolveWhen)
      if (laidOut(selector)) {
        settle()
        return
      }
      const observer = new MutationObserver(() => {
        if (!laidOut(selector)) return
        observer.disconnect()
        settle()
      })
      observer.observe(document, { subtree: true, childList: true, attributes: true })
    })
  void globalThis.whenPainted(ready).then((at) => {
    marks.ready = at
  })
  new PerformanceObserver((entries) => {
    for (const entry of entries.getEntries()) if (entry.name === "first-contentful-paint") marks.fcp = entry.startTime
  }).observe({ type: "paint", buffered: true })
  new PerformanceObserver((entries) => {
    for (const entry of entries.getEntries()) marks.blocked += Math.max(0, entry.duration - 50)
  }).observe({ type: "longtask", buffered: true })
  new PerformanceObserver((entries) => {
    for (const entry of entries.getEntries()) marks.shift += entry.value
  }).observe({ type: "layout-shift", buffered: true })
  new PerformanceObserver((entries) => {
    for (const entry of entries.getEntries())
      if (entry.interactionId) marks.longest = Math.max(marks.longest, entry.duration)
  }).observe({ type: "event", buffered: true, durationThreshold: 16 })
}

const rows = "tbody tr td a"
const form = "form input"
const create = (page) =>
  page
    .locator("header ~ *, main")
    .getByRole("button", { name: /^Crear|^Nuev|order/i })
    .first()

const scenarios = {
  list: { path: "/orders", ready: rows },
  "list-dialog": { path: "/orders?form=dialog", ready: rows },
  record: { path: "/orders/7", ready: "main dl, main [data-slot=description-list]" },
  create: { path: "/orders/new", ready: form },
  edit: { path: "/orders/7/edit", ready: form },
  // Spec: New pressed as soon as the rows show, and once the page has been idle; on a page of its own and in a dialog.
  "open-now": { path: "/orders", ready: rows, open: form },
  "open-idle": { path: "/orders", ready: rows, open: form, settle: 3000 },
  "open-dialog-now": { path: "/orders?form=dialog", ready: rows, open: `[role=dialog] ${form}` },
  "open-dialog-idle": { path: "/orders?form=dialog", ready: rows, open: `[role=dialog] ${form}`, settle: 3000 },
}

async function measure(browser, origin, scenario, { cpu, network }) {
  const { page, context, cdp, errors } = await openPage(browser, { cpu, network: networks[network] })
  try {
    await page.addInitScript(observe, scenario.ready)
    await cdp.send("Performance.enable")
    await page.goto(`${origin}${scenario.path}`, { waitUntil: "commit" })
    await page.waitForFunction(() => globalThis.resourceLoad?.ready !== null, undefined, { timeout: 60_000 })
    const script = async () => {
      const { metrics } = await cdp.send("Performance.getMetrics")
      return (name) => metrics.find((metric) => metric.name === name).value * 1000
    }
    const atReady = await script()
    if (!scenario.open) await page.waitForTimeout(300)
    const marks = await page.evaluate(async () => {
      while (globalThis.resourceLoad.fcp === null) await new Promise((next) => setTimeout(next, 5))
      return { ...globalThis.resourceLoad }
    })
    const result = {
      fcp: marks.fcp,
      ready: marks.ready,
      script: atReady("ScriptDuration"),
      task: atReady("TaskDuration"),
      blocked: marks.blocked,
    }
    if (scenario.open) {
      if (scenario.settle) await page.waitForTimeout(scenario.settle)
      const button = create(page)
      const box = await button.boundingBox()
      const shiftBefore = await page.evaluate((selector) => {
        globalThis.openedAfter = undefined
        addEventListener(
          "pointerdown",
          (event) => {
            void globalThis.whenPainted(selector).then((at) => {
              globalThis.openedAfter = at - event.timeStamp
            })
          },
          { once: true, capture: true },
        )
        return globalThis.resourceLoad.shift
      }, scenario.open)
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 })
      await page.mouse.down()
      await page.mouse.up()
      await page.waitForFunction(() => globalThis.openedAfter !== undefined, undefined, { timeout: 60_000 })
      await page.waitForTimeout(400)
      Object.assign(
        result,
        await page.evaluate(
          (before) => ({
            open: globalThis.openedAfter,
            inp: globalThis.resourceLoad.longest,
            openShift: globalThis.resourceLoad.shift - before,
          }),
          shiftBefore,
        ),
      )
    }
    if (errors.length > 0) throw new Error(errors.join("\n"))
    return result
  } finally {
    await context.close()
  }
}

const direct = import.meta.url === pathToFileURL(process.argv[1] ?? "").href
const only = direct ? process.argv.slice(2).filter((arg) => !arg.startsWith("--")) : []
const built = direct ? option("build") : undefined
if (built) {
  await buildApp(built)
  let total = 0
  for (const name of await readdir(join(buildDir(built), "assets")))
    if (name.endsWith(".js")) total += gzipSync(await readFile(join(buildDir(built), "assets", name))).length
  console.log(`Built ${built}: ${String(round(total / 1024))} KB gzip of JavaScript in all`)
}
export { buildApp, buildDir, measure, observe, scenarios, serveApp }

if (only.length > 0) {
  const runs = Number(option("runs", "7"))
  const cpus = option("cpu", "1,4").split(",").map(Number)
  const network = option("network", "4g")
  const chosen = option("only", Object.keys(scenarios).join(",")).split(",")
  const raw = {}
  const browser = await launch()
  const servers = Object.fromEntries(
    await Promise.all(only.map(async (label) => [label, await serveApp(buildDir(label))])),
  )
  try {
    for (let run = 0; run < runs; run += 1)
      for (const cpu of cpus)
        for (const name of chosen)
          // Perf: the builds alternate, so a slow spell of the machine hits each of them alike.
          for (const label of run % 2 === 0 ? only : only.toReversed()) {
            const result = await measure(browser, servers[label].origin, scenarios[name], { cpu, network })
            ;(raw[`${name}|${String(cpu)}|${label}`] ??= []).push(result)
          }
  } finally {
    await browser.close()
    for (const server of Object.values(servers)) server.close()
  }
  const table = Object.entries(raw).map(([key, results]) => {
    const [scenario, cpu, label] = key.split("|")
    const cells = Object.keys(results[0]).map((metric) => {
      const values = results.map((result) => result[metric])
      const digits = metric === "openShift" ? 3 : 0
      const shown = [percentile(values, 50), Math.min(...values), Math.max(...values)].map((value) =>
        String(round(value, digits)),
      )
      return [metric, `${shown[0]} (${shown[1]}–${shown[2]})`]
    })
    return { scenario, cpu: `${cpu}×`, build: label, ...Object.fromEntries(cells) }
  })
  table.sort((a, b) => a.scenario.localeCompare(b.scenario) || a.cpu.localeCompare(b.cpu))
  console.log(`Median (lowest–highest) of ${String(runs)} cold loads, network ${network}, ms`)
  console.table(table)
  await mkdir(resolve(here, "results"), { recursive: true })
  await writeFile(resolve(here, "results", `resource-load-${option("name", only.join("-"))}.json`), JSON.stringify(raw))
}
