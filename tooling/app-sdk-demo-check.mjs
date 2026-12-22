/* oxlint-disable no-await-in-loop -- each step drives the page in order */
import { chromium } from "playwright"

import { parseActionRefusal } from "../registry/lib/action-refusal.ts"
import { serve } from "./site-browser.mjs"

const failures = []
const requireWebMcp = process.argv.includes("--require-webmcp")
const route = "docs/app-sdk-demo/"

function check(label, ok, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${detail && !ok ? `: ${detail.slice(0, 600)}` : ""}`)
  if (!ok) failures.push(label)
}

function standInModelContext() {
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
}

function pageTools(page) {
  return {
    names: () => page.evaluate(async () => (await document.modelContext.getTools()).map((tool) => tool.name)),
    call: (name, input) =>
      page.evaluate(
        async ({ name: wanted, input: given }) => {
          const tool = (await document.modelContext.getTools()).find((each) => each.name === wanted)
          const output = await document.modelContext.executeTool(tool, given)
          return typeof output === "string" ? JSON.parse(output) : output
        },
        { name, input },
      ),
  }
}

async function protocolTools(page) {
  const cdp = await page.context().newCDPSession(page)
  const tools = new Map()
  const responses = new Map()
  const waiting = new Map()
  cdp.on("WebMCP.toolsAdded", ({ tools: added }) => {
    for (const tool of added) tools.set(tool.name, tool)
  })
  cdp.on("WebMCP.toolsRemoved", ({ tools: removed }) => {
    for (const tool of removed) tools.delete(tool.name)
  })
  cdp.on("WebMCP.toolResponded", (response) => {
    const resolve = waiting.get(response.invocationId)
    if (resolve) resolve(response)
    else responses.set(response.invocationId, response)
  })
  await cdp.send("WebMCP.enable")
  return {
    names: () => [...tools.keys()],
    async call(name, input) {
      const tool = tools.get(name)
      if (!tool) throw new Error(`No WebMCP tool "${name}". Tools: ${[...tools.keys()].join(", ")}`)
      const { invocationId } = await cdp.send("WebMCP.invokeTool", { frameId: tool.frameId, toolName: name, input })
      const response =
        responses.get(invocationId) ?? (await new Promise((resolve) => waiting.set(invocationId, resolve)))
      if (response.status !== "Completed") throw new Error(`${name} ${response.status}: ${JSON.stringify(response)}`)
      return typeof response.output === "string" ? JSON.parse(response.output) : response.output
    },
  }
}

const statusOf = async (page, number) =>
  (
    await page
      .locator("[data-slot=shell] tbody tr", { hasText: number })
      .first()
      .locator("[data-slot=status-pill]")
      .first()
      .innerText()
  ).trim()

const errorOf = (result) => JSON.stringify(result.error ?? result)

async function scenario(page, tools, via) {
  const act = (ref, action, ...args) => tools.call("act", { steps: [{ ref, action, args }] })

  const names = await tools.names()
  check(
    `${via}: the demo publishes snapshot, query and act`,
    ["snapshot", "query", "act"].every((name) => names.includes(name)),
  )

  const toOrders = await act("Pages", "navigate", "orders")
  check(`${via}: navigate to the orders through the nav`, toOrders.ok === true, errorOf(toOrders))
  await page.locator("[data-slot=shell] tr", { hasText: "SO-" }).first().waitFor()
  const snapshot = await tools.call("snapshot", {})
  for (const label of ["Orders list", "orders.markPaid", "orders.cancel", "orders.export", "Orders records"]) {
    check(
      `${via}: the snapshot lists ${label}`,
      snapshot.some((entry) => entry.label === label),
    )
  }

  const filtered = await act("Orders list", "filter", "status", ["pending"])
  check(`${via}: filter the list to pending orders`, filtered.ok === true, errorOf(filtered))
  await page.waitForFunction(() => {
    const pills = [...document.querySelectorAll("[data-slot=shell] tbody [data-slot=status-pill]")]
    return pills.length > 0 && pills.every((pill) => pill.textContent.trim() === "Pending")
  })
  const firstPending = await page.locator("[data-slot=shell] tbody tr").first().textContent()
  const number = /SO-\d+/.exec(firstPending ?? "")?.[0]
  check(`${via}: a pending order shows`, number !== undefined, firstPending ?? "")
  const id = 1161 - Number(number?.slice(3))

  const asViewer = await act("Signed in as", "setValue", "viewer")
  check(`${via}: sign in as a viewer`, asViewer.ok === true, errorOf(asViewer))
  const refused = await act("orders.markPaid", "run", { target: { id } })
  check(
    `${via}: a viewer's mark as paid fails with the role's reason`,
    refused.ok === false && JSON.stringify(refused.error).includes("Your role can only look."),
    errorOf(refused),
  )
  check(
    `${via}: parseActionRefusal reads the refused step`,
    parseActionRefusal(refused.error)?.kind === "refused",
    JSON.stringify(parseActionRefusal(refused.error)),
  )
  const kept = await statusOf(page, number)
  check(`${via}: the refused order stays pending`, kept === "Pending", kept)

  await act("Signed in as", "setValue", "admin")
  const paid = await act("orders.markPaid", "run", { target: { id } })
  check(`${via}: an administrator marks it as paid`, paid.ok === true, errorOf(paid))
  await page
    .locator("[data-slot=shell] tr", { hasText: number })
    .first()
    .locator("[data-slot=status-pill]", { hasText: "Paid" })
    .waitFor()
    .catch(() => undefined)
  const again = await act("orders.markPaid", "run", { target: { id } })
  check(
    `${via}: marking a paid order fails with why`,
    again.ok === false && JSON.stringify(again.error).includes("Only pending orders can be marked as paid."),
    errorOf(again),
  )

  const spanish = await act("Language", "setValue", "es")
  check(`${via}: switch the shop to Spanish`, spanish.ok === true, errorOf(spanish))
  await page.getByRole("button", { name: "Nuevo pedido" }).waitFor()
  check(`${via}: the list speaks Spanish`, (await page.getByRole("button", { name: "Nuevo pedido" }).count()) === 1)
  const denied = act("orders.approve", "run", { target: { id } })
  const approval = page.getByRole("alertdialog", { name: "Un agente necesita tu aprobación" })
  await approval.waitFor()
  const words = (await approval.innerText()).replace(/\s+/g, " ").trim()
  check(
    `${via}: in Spanish the approval dialog is all in Spanish`,
    words ===
      `Un agente necesita tu aprobación Qué va a hacer: aprobar el pedido ${number}, que lo marca como pagado y listo para enviar Denegar Aprobar`,
    words,
  )
  await approval.getByRole("button", { name: "Denegar" }).click()
  check(`${via}: denied in Spanish, the step fails`, (await denied).ok === false)
  const english = await act("Idioma", "setValue", "en")
  check(`${via}: and back to English`, english.ok === true, errorOf(english))

  const toCustomers = await act("Pages", "navigate", "customers")
  check(`${via}: navigate to the customers`, toCustomers.ok === true, errorOf(toCustomers))
}

async function nextFrame(page) {
  await page.evaluate(
    () =>
      new Promise((done) => {
        requestAnimationFrame(() => requestAnimationFrame(() => done()))
      }),
  )
}

async function isPending(page, tools) {
  await tools.call("act", { steps: [{ ref: "Pages", action: "navigate", args: ["orders"] }] })
  const until = Date.now() + 10_000
  while (Date.now() < until) {
    const filters = (await tools.call("snapshot", {})).find((entry) => entry.component === "server-filters")
    if (filters) {
      await tools.call("act", { steps: [{ ref: filters.ref, action: "filter", args: ["status", ["pending"]] }] })
      break
    }
    await nextFrame(page)
  }
  for (let tries = 0; tries < 100; tries += 1) {
    const found = await tools.call("query", { text: "SO-1158" })
    if (Array.isArray(found) && found.some((entry) => entry.items?.some((item) => item.label === "SO-1158")))
      return true
    await nextFrame(page)
  }
  return false
}

const lastStep = (runner) => runner.locator("li[data-status]").last()

async function finished(page) {
  await page.waitForFunction(() => !document.querySelector("[data-slot=agent-runner] [aria-busy=true]"), undefined, {
    timeout: 30_000,
  })
}

async function runnerScenario(page, tools, width) {
  const via = `runner at ${String(width)}px`
  const runner = page.locator("[data-slot=agent-runner]")
  await runner.getByRole("button", { name: "Try it with an agent" }).click()
  const approval = page.getByRole("alertdialog", { name: "An agent needs your approval" })

  await runner.getByRole("button", { name: /approve SO-1158/ }).click()
  await approval.waitFor({ timeout: 30_000 })
  check(
    `${via}: orders.approve waits for the person`,
    (await approval.innerText()).includes("approve order SO-1158"),
    await approval.innerText(),
  )
  check(
    `${via}: the waiting step says so`,
    (await lastStep(runner).getAttribute("data-status")) === "waiting",
    await lastStep(runner).innerText(),
  )
  await approval.getByRole("button", { name: "Deny" }).click()
  await finished(page)
  check(`${via}: a denied approval fails the step`, (await lastStep(runner).getAttribute("data-status")) === "failed")
  check(`${via}: and SO-1158 stays pending`, await isPending(page, tools))

  await runner.getByRole("button", { name: /approve SO-1158/ }).click()
  await approval.waitFor({ timeout: 30_000 })
  await approval.getByRole("button", { name: "Approve" }).click()
  await finished(page)
  const approved = await lastStep(runner).innerText()
  check(`${via}: an approved step runs`, (await lastStep(runner).getAttribute("data-status")) === "done", approved)
  check(`${via}: and shows the response`, approved.includes('"ok": true'), approved)

  await runner.getByRole("button", { name: /markPaid as a viewer/ }).click()
  await finished(page)
  const refused = await lastStep(runner).innerText()
  check(`${via}: a viewer's markPaid fails with the reason`, refused.includes("Your role can only look."), refused)
  check(
    `${via}: the refusal is announced`,
    (await runner.locator("output").innerText()).includes("Your role can only look."),
  )
  const sentence = await lastStep(runner).locator("[data-slot=agent-runner-error]").innerText()
  check(
    `${via}: the step shows the refusal's sentence, not its tag`,
    sentence.includes("Your role can only look.") && !sentence.includes("[unavailable:"),
    sentence,
  )

  await runner.getByRole("button", { name: /Switch to Spanish/ }).click()
  await finished(page)
  const names = await lastStep(runner).innerText()
  check(
    `${via}: in Spanish the labels change and the action ids stay`,
    names.includes("Páginas") && names.includes('"navigate"') && (width < 760 || names.includes("orders.markPaid")),
    names,
  )

  await runner.getByRole("button", { name: /markPaid as a viewer/ }).click()
  await finished(page)
  const rechazado = await lastStep(runner).innerText()
  check(
    `${via}: in Spanish the refusal reads in Spanish`,
    rechazado.includes("Se ha rechazado orders.markPaid: Tu rol solo puede consultar."),
    rechazado,
  )

  await runner.getByRole("button", { name: "Reset the demo" }).click()
  await page.getByRole("button", { name: "New order" }).or(page.getByText("Latest orders")).first().waitFor()
  const snapshot = await tools.call("snapshot", {})
  const role = snapshot.find((entry) => entry.label === "Signed in as")
  const language = snapshot.find((entry) => entry.label === "Language")
  check(`${via}: reset signs in as an administrator again`, role?.value === "admin", JSON.stringify(role))
  check(`${via}: reset speaks English again`, language?.value === "en", JSON.stringify(language))
  check(`${via}: reset puts SO-1158 back to pending`, await isPending(page, tools))
  check(`${via}: reset clears the log`, (await runner.locator("li[data-status]").count()) === 0)
}

async function toolsReady(page, tools) {
  const until = Date.now() + 20_000
  while (Date.now() < until) {
    if ((await tools.names()).includes("act")) return
    await nextFrame(page)
  }
  throw new Error("The demo never published its WebMCP tools.")
}

async function openDemo(browser, { args, width = 1440 } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 900 } })
  if (!args) await context.addInitScript(standInModelContext)
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  const errors = []
  page.on("console", (message) => message.type() === "error" && errors.push(message.text()))
  page.on("pageerror", (error) => errors.push(error.message))
  return { page, context, errors }
}

let native = true
const site = await serve()
try {
  const [defaultBrowser, webMcpBrowser] = await Promise.all([
    chromium.launch({ channel: "chrome" }),
    chromium.launch({ channel: "chrome", args: ["--enable-features=WebMCP"] }),
  ])
  try {
    await Promise.all([
      (async () => {
        const { page, context, errors } = await openDemo(defaultBrowser)
        try {
          await page.goto(site.origin + route)
          const tools = pageTools(page)
          await toolsReady(page, tools)
          await scenario(page, tools, "stand-in modelContext")
          check("the demo logs no errors", errors.length === 0, errors.join(" | "))
        } finally {
          await context.close()
        }
      })(),
      ...[1440, 390].map(async (width) => {
        const { page, context, errors } = await openDemo(defaultBrowser, { width })
        try {
          await page.goto(site.origin + route)
          const tools = pageTools(page)
          await toolsReady(page, tools)
          await runnerScenario(page, tools, width)
          check(`the runner at ${String(width)}px logs no errors`, errors.length === 0, errors.join(" | "))
        } finally {
          await context.close()
        }
      }),
      (async () => {
        const { page, context } = await openDemo(webMcpBrowser, { args: true })
        try {
          native = await page.evaluate(() => typeof document.modelContext?.registerTool === "function")
          if (native) {
            const tools = await protocolTools(page)
            await page.goto(site.origin + route)
            await toolsReady(page, tools)
            await scenario(page, tools, "WebMCP over CDP")
          }
        } finally {
          await context.close()
        }
      })(),
    ])
  } finally {
    await Promise.all([defaultBrowser.close(), webMcpBrowser.close()])
  }
} finally {
  await site.close()
}
if (!native) {
  const message = "this Chrome has no document.modelContext with --enable-features=WebMCP (Chrome 158 or later has it)"
  if (requireWebMcp) failures.push(message)
  console.log(`${requireWebMcp ? "FAIL" : "skip"} WebMCP over CDP: ${message}`)
}

if (failures.length > 0) {
  console.error(`\n${failures.length} demo check(s) failed`)
  process.exit(1)
}
console.log("\napp-sdk demo checks passed")
