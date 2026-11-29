import { createServer } from "node:http"
import { readFile, stat } from "node:fs/promises"
import { extname, join, resolve } from "node:path"
import { gzipSync } from "node:zlib"

import { chromium } from "playwright"

const option = (name, fallback) =>
  process.argv.find((argument) => argument.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback

const dist = resolve(option("dir", join(import.meta.dirname, "..", "..", "apps/site/dist")))
const runs = Number(option("runs", "5"))
const software = process.argv.includes("--software")

const types = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".json": "application/json",
}
const compressed = new Map()

async function respond(request, response) {
  const path = decodeURIComponent(new URL(request.url, "http://localhost").pathname)
  let file = join(dist, path)
  const found = await stat(file).catch(() => null)
  if (found?.isDirectory()) file = join(file, "index.html")
  const body = compressed.get(file) ?? (await readFile(file).then(gzipSync, () => null))
  if (!body) {
    response.writeHead(404).end()
    return
  }
  compressed.set(file, body)
  response.writeHead(200, {
    "content-type": types[extname(file)] ?? "application/octet-stream",
    "content-encoding": "gzip",
    "cache-control": path.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache",
  })
  response.end(body)
}

const items = [
  { name: "safe-vault", shown: '[data-slot="safe-vault"][data-vault="3d"]' },
  { name: "vinyl-scrubber", shown: '[data-slot="vinyl-turntable"][data-renderer="webgl"]' },
]

const watchFirstFrame = (selector) => {
  window.firstFrame = new Promise((done) => {
    const look = () => {
      if (!document.querySelector(selector)) return false
      performance.mark("3d")
      done(performance.now())
      return true
    }
    const observer = new MutationObserver(() => look() && observer.disconnect())
    observer.observe(document, { subtree: true, childList: true, attributes: true })
  })
}

async function visit(context, url, selector, rate) {
  const page = await context.newPage()
  const client = await context.newCDPSession(page)
  if (rate > 1) await client.send("Emulation.setCPUThrottlingRate", { rate })
  await page.addInitScript(watchFirstFrame, selector)
  await page.goto(url, { waitUntil: "commit" })
  const milliseconds = await Promise.race([
    page.evaluate(() => window.firstFrame),
    page.waitForTimeout(30_000).then(() => Number.NaN),
  ])
  await page.close()
  return milliseconds
}

const median = (values) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)]

const server = createServer((request, response) => void respond(request, response))
await new Promise((ready) => server.listen(0, "127.0.0.1", ready))
const origin = `http://127.0.0.1:${String(server.address().port)}`
const browser = await chromium.launch({
  channel: "chrome",
  args: software ? [] : ["--enable-gpu", "--use-angle=d3d11", "--ignore-gpu-blocklist"],
})
try {
  const probe = await browser.newPage()
  const gl = await probe.evaluate(() => {
    const context = document.createElement("canvas").getContext("webgl2")
    const debug = context?.getExtension("WEBGL_debug_renderer_info")
    return context ? String(context.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : context.RENDERER)) : "none"
  })
  console.log(`WebGL: ${gl}`)
  await probe.close()
  for (const { name, shown } of items) {
    const url = `${origin}/docs/components/${name}/`
    for (const rate of [1, 4]) {
      const cold = []
      const warm = []
      for (let run = 0; run < runs; run++) {
        const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 })
        cold.push(await visit(context, url, shown, rate))
        warm.push(await visit(context, url, shown, rate))
        await context.close()
      }
      console.log(
        `${name} CPU ×${String(rate)}: visit to first 3D frame, cold ${median(cold).toFixed(0)} ms, warm ${median(warm).toFixed(0)} ms (median of ${String(runs)}; cold ${cold.map(Math.round).join(" ")}; warm ${warm.map(Math.round).join(" ")})`,
      )
    }
  }
} finally {
  await browser.close()
  server.close()
}
