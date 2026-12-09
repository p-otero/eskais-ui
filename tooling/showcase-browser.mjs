import { spawn, spawnSync } from "node:child_process"
import { appendFileSync } from "node:fs"
import { createServer } from "node:net"
import { resolve } from "node:path"

import { chromium } from "playwright"

const apps = resolve(import.meta.dirname, "..", "apps")

async function freePort() {
  const server = createServer()
  await new Promise((ready) => server.listen(0, "127.0.0.1", ready))
  const { port } = server.address()
  await new Promise((closed) => server.close(closed))
  return port
}

/** Opens the showcase's home page, which renders every section. */
function withShowcase(run, pageOptions = {}, launchOptions = {}) {
  return withApp("showcase", run, pageOptions, launchOptions, "/")
}

/**
 * Opens the showcase on a blank page, for a check that goes to its own `?demo=` pages: the home page renders every
 * section, which takes seconds on a slow runner, and a check that never loads it needn't run for every component.
 */
function withShowcaseDemo(run, pageOptions = {}, launchOptions = {}) {
  return withApp("showcase", run, pageOptions, launchOptions, "/?demo=blank")
}

/** Needs the docs site built with `bun run build:site`. */
function withSite(run, pageOptions = {}, launchOptions = {}) {
  return withApp("site", run, pageOptions, launchOptions, "/")
}

async function withApp(app, run, pageOptions, launchOptions, path) {
  const port = await freePort()
  const server = spawn("npx", ["vite", "preview", "--port", String(port), "--strictPort"], {
    cwd: resolve(apps, app),
    stdio: ["ignore", "pipe", "inherit"],
    shell: process.platform === "win32",
    detached: process.platform !== "win32",
  })
  await new Promise((ready) => server.stdout.on("data", (chunk) => String(chunk).includes(String(port)) && ready()))
  const browser = instrumented(await chromium.launch({ channel: "chrome", ...launchOptions }))
  const errors = []
  try {
    const page = await browser.newPage({ viewport: { width: 1100, height: 900 }, deviceScaleFactor: 2, ...pageOptions })
    page.setDefaultTimeout(10_000 * cpuRate)
    // Workaround: Playwright reports a rejection with a value that isn't an `Error` (pdf.js's exceptions) by its minified
    // class name alone, so the page describes each one to the console as it happens.
    await page.addInitScript((marker) => {
      addEventListener("unhandledrejection", ({ reason }) => {
        const described =
          reason !== null && typeof reason === "object"
            ? [reason.constructor?.name, reason.name, reason.message, reason.stack].filter(Boolean).join(" | ")
            : String(reason)
        console.debug(`${marker} ${described}`)
      })
    }, rejectionMarker)
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(consoleError(page, message))
      else if (message.type() === "debug" && message.text().startsWith(rejectionMarker))
        errors.push(`${whenAndWhere(page)} ${message.text()}`)
    })
    page.on("pageerror", (error) => {
      const described = [...new Set([error.name, error.message, error.stack].filter(Boolean))].join(" | ")
      errors.push(`${whenAndWhere(page)} uncaught ${described}`)
    })
    await page.goto(new URL(path, `http://localhost:${String(port)}/`).href)
    await rendered(page)
    await run(page)
  } finally {
    await browser.close()
    // Workaround: npx starts vite as a grandchild that keeps our stdout pipe open, so kill the whole tree or Node never exits.
    if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(server.pid), "/T", "/F"])
    else process.kill(-server.pid, "SIGTERM")
    server.stdout.destroy()
  }
  const logged = await Promise.all(errors)
  if (logged.length > 0) throw new Error(`Console errors:\n${logged.join("\n")}`)
}

const started = performance.now()
const rejectionMarker = "[unhandled rejection]"

function whenAndWhere(page) {
  const seconds = ((performance.now() - started) / 1000).toFixed(1)
  return `[${seconds}s ${page.url()}]`
}

async function consoleError(page, message) {
  const at = whenAndWhere(page)
  const { url, lineNumber, columnNumber } = message.location()
  const source = url ? ` (${url}:${String(lineNumber)}:${String(columnNumber)})` : ""
  // Workaround: `message.text()` reads a value that isn't an `Error` (pdf.js's exceptions) as its minified class name.
  const details = await Promise.all(
    message.args().map((arg) =>
      arg
        .evaluate((value) => {
          if (value === null || typeof value !== "object") return null
          const name = value.name ?? value.constructor?.name
          return [name, value.message, value.stack].filter(Boolean).join(" | ")
        })
        .catch(() => null),
    ),
  )
  const described = details.filter(Boolean)
  return `${at} ${message.text()}${source}${described.length > 0 ? `\n  ${described.join("\n  ")}` : ""}`
}

const cpuRate = Math.max(1, Number(process.env.CHECK_CPU_THROTTLE ?? 1))
const demoLog = process.env.CHECK_DEMO_LOG

function instrumented(browser) {
  if (cpuRate === 1 && !demoLog) return browser
  const instrument = async (page) => {
    if (demoLog) {
      page.on("framenavigated", (frame) => {
        if (frame === page.mainFrame()) appendFileSync(demoLog, `${frame.url()}\n`)
      })
    }
    if (cpuRate > 1) {
      const cdp = await page.context().newCDPSession(page)
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpuRate })
    }
  }
  const newContext = browser.newContext.bind(browser)
  browser.newContext = async (...args) => {
    const context = await newContext(...args)
    const newPage = context.newPage.bind(context)
    context.newPage = async () => {
      const page = await newPage()
      await instrument(page)
      return page
    }
    return context
  }
  browser.newPage = async (options) => (await browser.newContext(options)).newPage()
  return browser
}

/** Waits for the showcase page to mount (it loads its page module first) and for its fonts. */
async function rendered(page) {
  // Perf: the home page renders every section, about 4 s on a fast machine and over 30 s with the CPU at a quarter.
  await page
    .locator("#root > *")
    .first()
    .waitFor({ state: "attached", timeout: 60_000 * cpuRate })
  await page.evaluate(() => document.fonts.ready)
}

async function setAppearance(page, theme, mode, palette) {
  // Perf: a theme, palette or mode restyles every section of the home page, which takes as long as rendering it.
  const restyle = { timeout: 60_000 * cpuRate }
  await page.getByRole("radiogroup", { name: "Theme", exact: true }).getByRole("radio", { name: theme }).click(restyle)
  if (palette) await page.getByRole("radio", { name: palette, exact: false }).click(restyle)
  const dark = page.getByRole("button", { name: "Dark mode" })
  if ((mode === "dark") !== ((await dark.getAttribute("aria-pressed")) === "true")) await dark.click(restyle)
  // Workaround: the pointer stays where the last click left it, and a check that then scrolls the page can slide a
  // control that opens on hover under it (the navigation menu's triggers), whose popup covers what it measures.
  await page.mouse.move(0, 0)
  await page.waitForTimeout(250)
  // Workaround: inside `content-visibility: auto` columns off screen, a color transition only starts when something
  // reads the style, so axe would read the previous theme's colors. Start them all, then finish them.
  await page.evaluate(() => {
    for (const element of document.querySelectorAll("*")) void getComputedStyle(element).color
    for (const animation of document.getAnimations()) {
      if (animation instanceof CSSTransition) animation.finish()
    }
  })
}

export { rendered, setAppearance, withShowcase, withShowcaseDemo, withSite }
