import { spawn, spawnSync } from "node:child_process"
import { appendFileSync, existsSync } from "node:fs"
import { readFile, stat } from "node:fs/promises"
import { createServer as createHttpServer } from "node:http"
import { createServer } from "node:net"
import { extname, join, normalize, resolve } from "node:path"

import { chromium } from "playwright"

import { createE2E, playwrightTabOpener } from "../packages/app-sdk/src/testing/index.ts"

const apps = resolve(import.meta.dirname, "..", "apps")

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".webp": "image/webp",
  ".xml": "application/xml",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".glb": "model/gltf-binary",
  ".wasm": "application/wasm",
  ".bin": "application/octet-stream",
  ".task": "application/octet-stream",
  ".pdf": "application/pdf",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xls": "application/vnd.ms-excel",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
}

async function resolveStaticFile(dist, pathname) {
  const relative = normalize(decodeURIComponent(pathname.slice(1))).replace(/^(\.\.[/\\])+/, "")
  let file = join(dist, relative)
  try {
    if ((await stat(file)).isDirectory()) file = join(file, "index.html")
    await stat(file)
    return file
  } catch {
    return undefined
  }
}

async function serveDist(app) {
  const dist = resolve(apps, app, "dist")
  const server = createHttpServer(async (request, response) => {
    const { pathname } = new URL(request.url ?? "/", "http://localhost")
    const file = await resolveStaticFile(dist, pathname)
    if (!file) {
      response.writeHead(404, { "content-type": "text/plain; charset=utf-8" })
      response.end("Not found")
      return
    }
    response.writeHead(200, { "content-type": mimeTypes[extname(file)] ?? "application/octet-stream" })
    response.end(await readFile(file))
  })
  await new Promise((ready) => server.listen(0, ready))
  const { port } = server.address()
  return {
    origin: `http://localhost:${String(port)}`,
    close: () => new Promise((done) => server.close(done)),
  }
}

function serveShowcase() {
  return serveDist("showcase")
}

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
  const sharedOrigin = app === "showcase" ? process.env.SHOWCASE_ORIGIN : undefined
  let origin = sharedOrigin
  let staticServer
  let viteServer
  if (!origin) {
    if (existsSync(resolve(apps, app, "dist", "index.html"))) {
      staticServer = await serveDist(app)
      origin = staticServer.origin
    } else {
      const port = await freePort()
      viteServer = spawn("npx", ["vite", "preview", "--port", String(port), "--strictPort"], {
        cwd: resolve(apps, app),
        stdio: ["ignore", "pipe", "inherit"],
        shell: process.platform === "win32",
        detached: process.platform !== "win32",
      })
      await new Promise((ready) =>
        viteServer.stdout.on("data", (chunk) => String(chunk).includes(String(port)) && ready()),
      )
      origin = `http://localhost:${String(port)}`
    }
  }
  const sharedWs = process.env.SHOWCASE_WS_ENDPOINT
  const useSharedBrowser = Boolean(sharedWs) && Object.keys(launchOptions).length === 0
  const rawBrowser = useSharedBrowser
    ? await chromium.connect(sharedWs)
    : await chromium.launch({ channel: "chrome", ...launchOptions })
  const openedContexts = new Set()
  const rawNewContext = rawBrowser.newContext.bind(rawBrowser)
  rawBrowser.newContext = async (...args) => {
    const context = await rawNewContext(...args)
    openedContexts.add(context)
    context.once("close", () => openedContexts.delete(context))
    return context
  }
  const browser = instrumented(rawBrowser)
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
    await page.goto(new URL(path, `${origin}/`).href)
    await rendered(page)
    await run(page)
  } finally {
    await Promise.all([...openedContexts].map((context) => context.close().catch(() => undefined)))
    await browser.close()
    if (staticServer) await staticServer.close()
    if (viteServer) {
      // Workaround: npx starts vite as a grandchild that keeps our stdout pipe open, so kill the whole tree or Node never exits.
      if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(viteServer.pid), "/T", "/F"])
      else process.kill(-viteServer.pid, "SIGTERM")
      viteServer.stdout.destroy()
    }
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

/** `browser` with every page it opens at `CHECK_CPU_THROTTLE` and in `CHECK_DEMO_LOG`. */
export function instrumented(browser) {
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
  // Workaround: inside `content-visibility: auto` columns off screen, a color transition only starts when something
  // reads the style, so axe would read the previous theme's colors. Wait a frame for React to commit, start them all,
  // finish them, and let the next frame paint.
  await page.evaluate(async () => {
    await new Promise((done) => requestAnimationFrame(done))
    for (const element of document.querySelectorAll("*")) void getComputedStyle(element).color
    for (const animation of document.getAnimations()) {
      if (animation instanceof CSSTransition) animation.finish()
    }
    await new Promise((done) => requestAnimationFrame(done))
  })
}

/**
 * Runs a showcase check on `@eskais/app-sdk/testing`'s `createE2E` runner with pooled reused tabs, atomic
 * `harness.reset()` via `?harness=1`, and shared CI server/Chrome reuse (`SHOWCASE_ORIGIN`, `SHOWCASE_WS_ENDPOINT`).
 */
async function withShowcaseE2E(run, options = {}) {
  const {
    home = false,
    route = home ? "/?harness=1" : "/?harness=1&demo=blank",
    lanes = 4,
    visualLanes = 4,
    freezeFlowAnimations = true,
    resetDefaults,
    viewport = { width: 1100, height: 900 },
    deviceScaleFactor = 2,
    contextOptions,
    initScripts,
    profiles,
    requireHarness = true,
    timeoutMs = 10_000 * cpuRate,
    launchOptions = {},
    setup,
    failOnConsoleError = true,
    failOnPageError = true,
    harness,
  } = options

  let origin = process.env.SHOWCASE_ORIGIN
  let staticServer
  let viteServer
  if (!origin) {
    if (existsSync(resolve(apps, "showcase", "dist", "index.html"))) {
      staticServer = await serveDist("showcase")
      origin = staticServer.origin
    } else {
      const port = await freePort()
      viteServer = spawn("npx", ["vite", "preview", "--port", String(port), "--strictPort"], {
        cwd: resolve(apps, "showcase"),
        stdio: ["ignore", "pipe", "inherit"],
        shell: process.platform === "win32",
        detached: process.platform !== "win32",
      })
      await new Promise((ready) =>
        viteServer.stdout.on("data", (chunk) => String(chunk).includes(String(port)) && ready()),
      )
      origin = `http://localhost:${String(port)}`
    }
  }

  const sharedWs = process.env.SHOWCASE_WS_ENDPOINT
  const useSharedBrowser = Boolean(sharedWs) && Object.keys(launchOptions).length === 0
  const rawBrowser = useSharedBrowser
    ? await chromium.connect(sharedWs)
    : await chromium.launch({ channel: "chrome", ...launchOptions })
  const openedContexts = new Set()
  const rawNewContext = rawBrowser.newContext.bind(rawBrowser)
  rawBrowser.newContext = async (...args) => {
    const context = await rawNewContext(...args)
    openedContexts.add(context)
    context.once("close", () => openedContexts.delete(context))
    return context
  }
  const browser = instrumented(rawBrowser)

  const e2e = createE2E({
    openTab: playwrightTabOpener(browser, {
      origin,
      route,
      viewport,
      deviceScaleFactor,
      contextOptions,
      initScripts,
      profiles,
      timeoutMs,
      async setup(page, lane, profile) {
        await page.addInitScript((marker) => {
          addEventListener("unhandledrejection", ({ reason }) => {
            const described =
              reason !== null && typeof reason === "object"
                ? [reason.constructor?.name, reason.name, reason.message, reason.stack].filter(Boolean).join(" | ")
                : String(reason)
            console.error(`${marker} ${described}`)
          })
        }, rejectionMarker)
        await rendered(page)
        if (setup) await setup(page, lane, profile)
      },
    }),
    lanes,
    visualLanes,
    requireHarness,
    freezeFlowAnimations,
    resetDefaults,
    failOnConsoleError,
    failOnPageError,
    harness: { timeoutMs: 60_000 * cpuRate, ...harness },
  })

  try {
    await run({ e2e, origin, browser })
  } finally {
    await e2e.close().catch(() => undefined)
    await Promise.all([...openedContexts].map((context) => context.close().catch(() => undefined)))
    await browser.close()
    if (staticServer) await staticServer.close()
    if (viteServer) {
      if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(viteServer.pid), "/T", "/F"])
      else process.kill(-viteServer.pid, "SIGTERM")
      viteServer.stdout.destroy()
    }
  }
}

export { rendered, serveShowcase, setAppearance, withShowcase, withShowcaseDemo, withShowcaseE2E, withSite }
