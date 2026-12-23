// Spec: plays the showcase's DJ booth in a Chrome window a person watches, for an agent in a terminal: GET /status
// reads the booth, POST /act { steps } plays it. Start the showcase first (`bun run dev`).
import { createServer } from "node:http"

import { chromium } from "playwright"

const option = (name, fallback) =>
  process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback
const url = option("url", "http://localhost:5173/?demo=dj-booth")
const port = Number(option("port", "5394"))
const booth = "DJ booth"

const args = ["--autoplay-policy=no-user-gesture-required", "--start-maximized", "--ignore-gpu-blocklist"]
const browser = await chromium
  .launch({ channel: "chrome", headless: false, args })
  .catch(() => chromium.launch({ headless: false, args }))
const context = await browser.newContext({ viewport: null })
// Spec: a stand-in for WebMCP's document.modelContext where Chrome doesn't ship it yet, so `registerTools` publishes
// the page's snapshot, query and act tools here as it does in a browser with site tools.
await context.addInitScript(() => {
  if (document.modelContext) return
  const tools = new Map()
  Object.defineProperty(document, "modelContext", {
    value: {
      registerTool(tool, { signal } = {}) {
        tools.set(tool.name, tool)
        signal?.addEventListener("abort", () => tools.delete(tool.name))
        return Promise.resolve()
      },
      getTools: async () => [...tools.values()],
      executeTool: async (tool, input) => JSON.stringify(await tools.get(tool.name).execute(input, {})),
    },
  })
})
const page = await context.newPage()
page.on("pageerror", (error) => console.error("page error:", error.message))
page.on("close", () => process.exit(0))
try {
  await page.goto(url)
} catch {
  console.error(`Couldn't open ${url}. Start the showcase with \`bun run dev\`, or pass --url.`)
  await browser.close()
  process.exit(1)
}
await page.locator('[data-slot="dj-booth-stage"]').scrollIntoViewIfNeeded()

const call = (name, input) =>
  page.evaluate(
    async ({ name: wanted, input: given }) => {
      const tool = (await document.modelContext.getTools()).find((each) => each.name === wanted)
      if (!tool) return { ok: false, error: { message: `The page has no ${wanted} tool yet.` } }
      const output = await document.modelContext.executeTool(tool, given)
      return typeof output === "string" ? JSON.parse(output) : output
    },
    { name, input },
  )

const body = (request) =>
  new Promise((resolve, reject) => {
    let text = ""
    request.setEncoding("utf8")
    request.on("data", (chunk) => (text += chunk))
    request.on("end", () => {
      try {
        resolve(text ? JSON.parse(text) : {})
      } catch (error) {
        reject(error)
      }
    })
  })

const routes = {
  "GET /status": async () => {
    const snapshot = await call("snapshot", {})
    return Array.isArray(snapshot) ? (snapshot.find((entry) => entry.label === booth) ?? null) : snapshot
  },
  "POST /act": async (request) => {
    const { steps = [] } = await body(request)
    return call("act", { steps: steps.map((step) => ({ ref: booth, ...step })) })
  },
}

createServer(async (request, response) => {
  const route = routes[`${request.method} ${request.url}`]
  response.setHeader("content-type", "application/json; charset=utf-8")
  if (!route) {
    response.statusCode = 404
    response.end(JSON.stringify({ error: "GET /status or POST /act" }))
    return
  }
  try {
    response.end(JSON.stringify(await route(request), null, 1))
  } catch (error) {
    response.statusCode = 500
    response.end(JSON.stringify({ error: String(error) }))
  }
}).listen(port, () => console.log(`The booth is live: GET http://localhost:${port}/status, POST /act`))
