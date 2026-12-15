import { mkdirSync } from "node:fs"
import { createRequire } from "node:module"
import { join, resolve } from "node:path"

import { withShowcaseE2E } from "./showcase-browser.mjs"

const axePath = createRequire(import.meta.url).resolve("axe-core/axe.min.js")
const shotsArg = process.argv.find((arg) => arg.startsWith("--screenshots="))
const shots = shotsArg ? resolve(shotsArg.slice("--screenshots=".length)) : undefined
if (shots) mkdirSync(shots, { recursive: true })
const failures = []

function check(label, ok, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${detail ? `: ${detail}` : ""}`)
  if (!ok) failures.push(label)
}

const phones = [
  { name: "390", viewport: { width: 390, height: 844 } },
  { name: "320", viewport: { width: 320, height: 568 } },
]

function simulateViewport({ height, offsetTop = 0 }) {
  // oxlint-disable-next-line unicorn/consistent-function-scoping -- runs in the page, which can't see module scope
  const define = (target, key, value) => Object.defineProperty(target, key, { configurable: true, get: () => value })
  globalThis.restoreSimulatedViewport = () => {
    for (const key of ["height", "offsetTop"]) delete visualViewport[key]
    visualViewport.dispatchEvent(new Event("resize"))
    dispatchEvent(new Event("resize"))
  }
  define(visualViewport, "height", height)
  define(visualViewport, "offsetTop", offsetTop)
  visualViewport.dispatchEvent(new Event("resize"))
  visualViewport.dispatchEvent(new Event("scroll"))
}

const frames = (page, count = 4) =>
  page.evaluate(async (n) => {
    for (let frame = 0; frame < n; frame += 1) await new Promise(requestAnimationFrame)
  }, count)

async function open(page, origin, query = "") {
  await page.goto(`${origin}/?demo=agent-chat&fast${query}`)
  await page.locator("[data-slot=mobile-nav]").waitFor()
  await page.evaluate(() => document.fonts.ready)
  await frames(page)
}

async function settleLooks(page) {
  await page.evaluate(
    () =>
      new Promise((done) => {
        requestAnimationFrame(() => {
          for (const animation of document.getAnimations()) {
            if (animation instanceof CSSTransition) animation.finish()
          }
          requestAnimationFrame(() => done())
        })
      }),
  )
}

async function shot(page, name) {
  if (!shots) return
  await page.screenshot({ path: join(shots, name) })
  console.log(`     ${join(shots, name)}`)
}

async function axeClean(page, label) {
  if (!(await page.evaluate(() => "axe" in window))) await page.addScriptTag({ path: axePath })
  const violations = await page.evaluate(async () => {
    const result = await window.axe.run(document, {
      runOnly: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa", "best-practice"],
    })
    return result.violations.map((v) => `${v.id}: ${v.nodes.map((node) => node.target.join(" ")).join(" | ")}`)
  })
  check(`${label}: 0 axe violations`, violations.length === 0, violations.join("; "))
}

const geometry = () => {
  // oxlint-disable-next-line unicorn/consistent-function-scoping -- runs in the page, which can't see module scope
  const box = (selector) => document.querySelector(selector)?.getBoundingClientRect()
  const log = document.querySelector("[role=log]")
  const last = [
    ...(log?.querySelectorAll(
      "[data-slot=conversation-message], [data-slot=conversation-activity], [data-slot=tool-approval]",
    ) ?? []),
  ].at(-1)
  return {
    bar: box("[data-slot=mobile-action-bar]"),
    nav: box("[data-slot=mobile-nav]"),
    log: log?.getBoundingClientRect(),
    lastBottom: last?.getBoundingClientRect().bottom,
    gap: log ? Math.round(log.scrollHeight - log.clientHeight - log.scrollTop) : null,
    scrollTop: log?.scrollTop,
    sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    viewportBottom: visualViewport.offsetTop + visualViewport.height,
  }
}

const smallTargets = () =>
  [
    ...document.querySelectorAll(
      "main button, main a, [data-slot=conversation-composer] button, [data-slot=mobile-nav] a",
    ),
  ]
    .filter((control) => control.checkVisibility() && control.getBoundingClientRect().width > 1)
    .flatMap((control) => {
      const row = control.matches("[data-slot=list-item-primary]") ? control.closest("[data-slot=list-item]") : null
      const box = (row ?? control).getBoundingClientRect()
      const hit = getComputedStyle(control, "::before")
      const pseudo = control.classList.contains("touch-target")
      const width = Math.max(box.width, pseudo ? Number.parseFloat(hit.width) || 0 : 0)
      const height = Math.max(box.height, pseudo ? Number.parseFloat(hit.height) || 0 : 0)
      if (control.closest("[data-slot=conversation-markdown]") && control.tagName === "A") return []
      const name = control.getAttribute("aria-label") ?? control.textContent?.trim()
      return width < 44 || height < 44 ? [`${name} ${String(Math.round(width))}×${String(Math.round(height))}`] : []
    })

const wrappedRows = () =>
  [...document.querySelectorAll("[data-slot=conversation-list] [data-slot=list-item]")].flatMap((row) => {
    const title = row.querySelector("[data-slot=list-item-primary]")?.getBoundingClientRect()
    const menu = row.querySelector("[data-slot=conversation-list-menu]")?.getBoundingClientRect()
    if (!title || !menu) return [`${row.textContent?.trim() ?? ""}: no title or menu`]
    const middle = menu.top + menu.height / 2
    return middle >= title.top && middle <= title.bottom ? [] : [`${row.textContent?.trim() ?? ""}`]
  })

async function send(page, text) {
  await page.getByRole("textbox", { name: "Message" }).tap()
  await page.keyboard.type(text)
  await page.getByRole("button", { name: "Send" }).tap()
}

async function untilReady(page) {
  await page.waitForFunction(
    () => document.querySelector("[data-slot=conversation-composer]")?.dataset.status === "ready",
  )
}

async function checkLayout(page, origin, phone) {
  const { name } = phone
  for (const view of ["chat", "threads", "memory", "stop"]) {
    await open(page, origin, `&view=${view}`)
    const at = await page.evaluate(geometry)
    check(`${name} ${view}: nothing overflows sideways`, at.sideways <= 0, `${String(at.sideways)}px`)
    const small = await page.evaluate(smallTargets)
    check(`${name} ${view}: every target is at least 44px`, small.length === 0, small.join(", "))
    if (view === "threads") {
      const wrapped = await page.evaluate(wrappedRows)
      check(`${name} threads: each row keeps its menu on the title's line`, wrapped.length === 0, wrapped.join(", "))
    }
  }
  await open(page, origin)
  const at = await page.evaluate(geometry)
  check(
    `${name}: the composer sits on the MobileNav`,
    Math.abs(at.bar.bottom - at.nav.top) < 1,
    `${at.bar.bottom} / ${at.nav.top}`,
  )
  check(`${name}: the log ends above the composer`, at.log.bottom <= at.bar.top + 1, `${at.log.bottom} / ${at.bar.top}`)
  const size = await page
    .getByRole("textbox", { name: "Message" })
    .evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize))
  check(`${name}: the message field is at least 16px`, size >= 16, String(size))
}

async function checkKeyboard(page, origin, phone) {
  const { height } = phone.viewport
  await open(page, origin)
  await send(page, "Fix it")
  await untilReady(page)
  await page.getByRole("textbox", { name: "Message" }).tap()
  await page.evaluate(simulateViewport, { height: Math.round(height * 0.55) })
  await frames(page, 6)
  let at = await page.evaluate(geometry)
  check(
    `${phone.name} keyboard: the composer ends where the keyboard starts`,
    Math.abs(at.bar.bottom - at.viewportBottom) < 1,
    JSON.stringify({ bar: at.bar.bottom, kb: at.viewportBottom }),
  )
  check(
    `${phone.name} keyboard: the log keeps its end in view`,
    at.gap <= 2 && at.lastBottom <= at.bar.top + 1,
    `gap ${at.gap}, last ${at.lastBottom}, bar ${at.bar.top}`,
  )
  await shot(page, `agent-chat-${phone.name}-keyboard.png`)

  await page.keyboard.type("One")
  for (let line = 0; line < 4; line += 1) await page.keyboard.press("Shift+Enter")
  await page.keyboard.type("Five")
  await frames(page, 6)
  at = await page.evaluate(geometry)
  check(
    `${phone.name} keyboard: a growing composer keeps the end in view`,
    at.gap <= 2 && at.lastBottom <= at.bar.top + 1,
    `gap ${at.gap}`,
  )

  await page.evaluate(() => globalThis.restoreSimulatedViewport())
  await frames(page, 6)
  await page.locator("[role=log]").evaluate((log) => (log.scrollTop = 0))
  await page.locator("[role=log]").dispatchEvent("wheel", { deltaY: -200 })
  await frames(page, 4)
  const before = (await page.evaluate(geometry)).scrollTop
  await page.getByRole("textbox", { name: "Message" }).tap()
  await page.evaluate(simulateViewport, { height: Math.round(height * 0.55) })
  await frames(page, 6)
  const after = (await page.evaluate(geometry)).scrollTop
  check(
    `${phone.name} keyboard: a reader scrolled up stays where they are`,
    Math.abs(after - before) <= 1,
    `${before} → ${after}`,
  )
  await page.evaluate(() => globalThis.restoreSimulatedViewport())
}

async function checkEnter(page, origin, phone) {
  const { height } = phone.viewport
  await open(page, origin)
  const field = page.getByRole("textbox", { name: "Message" })
  await field.tap()
  await page.evaluate(simulateViewport, { height: Math.round(height * 0.5) })
  await page.keyboard.type("Line")
  await page.keyboard.press("Enter")
  await page.keyboard.type("two")
  check(
    `${phone.name}: Enter on a touch keyboard starts a line`,
    (await field.inputValue()) === "Line\ntwo",
    JSON.stringify(await field.inputValue()),
  )
  await page.evaluate(() => globalThis.restoreSimulatedViewport())
  await frames(page)
  await page.keyboard.press("Enter")
  await page.waitForFunction(
    () => document.querySelector("[data-slot=conversation-composer]")?.dataset.status !== "ready",
  )
  check(`${phone.name}: Enter from a hardware keyboard sends`, (await field.inputValue()) === "")
  await untilReady(page)
}

async function checkStop(page, origin) {
  await open(page, origin, "&slow")
  await page.goto(`${origin}/?demo=agent-chat`)
  await page.locator("[data-slot=mobile-nav]").waitFor()
  await page.getByRole("textbox", { name: "Message" }).click()
  await page.keyboard.type("Fix it")
  await page.keyboard.press("Control+Enter")
  const button = page.locator("[data-slot=conversation-composer] button[data-action]")
  await page.waitForFunction(() => document.querySelector("[data-slot=conversation-message][aria-busy=true]") !== null)
  const handle = await button.elementHandle()
  check("Send became Stop", (await button.getAttribute("aria-label")) === "Stop")
  await button.focus()
  await page.keyboard.press("Escape")
  check(
    "Escape doesn't stop",
    (await page.locator("[data-slot=conversation-composer]").getAttribute("data-status")) === "streaming",
  )
  const busy = page.locator("[data-slot=conversation-message][aria-busy=true]")
  const marked = await busy.locator("h2").first().elementHandle()
  const initialLen = ((await busy.textContent()) ?? "").length
  await page
    .waitForFunction(
      (minLen) =>
        (document.querySelector("[data-slot=conversation-message][aria-busy=true]")?.textContent?.length ?? 0) > minLen,
      initialLen + 20,
      { timeout: 3000 },
    )
    .catch(() => {})
  const stillMarked = await page.evaluate((node) => node?.isConnected ?? false, marked)
  check("a streaming reply keeps the elements it already showed", stillMarked)
  await page.keyboard.press("Enter")
  await untilReady(page)
  check("Stop kept its element and focus", await page.evaluate((node) => document.activeElement === node, handle))
  const interrupted = page.locator("[data-slot=conversation-message][data-status=interrupted]")
  check("the interrupted reply keeps its text", ((await interrupted.textContent()) ?? "").includes("What I changed"))
  check("and offers to try again", (await interrupted.getByRole("button", { name: "Try again" }).count()) === 1)
}

// Perf: a token's cost is main-thread CPU time, not the wall clock. CPU time itself varies about twice between runners
// (CPU model, a busy sibling core, other checks), so it is read against a reference render timed in the same passes, on
// the same CPU under the same load, and against a token at 4 KB; load only adds, so the least of each counts.
const benchPasses = 3
const benchTokens = 80
const referenceRenders = 3
// Perf: a token parses its last two blocks, and runs of blocks off screen skip layout and paint, so its cost barely
// follows the reply's length: 1.2 to 1.4 times from 4 KB to 160 KB, and 3% of the reference render, on a desktop.
const maxShare = 0.12
const maxGrowth = 3

async function checkStreamingCost(page, origin) {
  const client = await page.context().newCDPSession(page)
  await client.send("Performance.enable")
  const threadTime = async () => {
    const { metrics } = await client.send("Performance.getMetrics")
    return (metrics.find((entry) => entry.name === "ThreadTime")?.value ?? 0) * 1000
  }
  const marks = new Map()
  await page.exposeFunction("benchMark", async (phase) => {
    marks.set(phase, await threadTime())
  })
  await page.goto(`${origin}/?demo=markdown-stream-bench`)
  await page.waitForFunction(() => typeof globalThis.streamBench === "function")
  const reference = async () => {
    const renders = []
    for (let render = 0; render < referenceRenders; render += 1) {
      await page.evaluate(() => globalThis.referenceBench(1))
      renders.push(marks.get("referenced") - marks.get("reference"))
    }
    return Math.min(...renders)
  }
  const stream = async (sizeKB) => {
    const run = await page.evaluate(([size, tokens]) => globalThis.streamBench(size, tokens), [sizeKB, benchTokens])
    return { ...run, cpuPerToken: (marks.get("done") - marks.get("tokens")) / benchTokens }
  }
  const passes = []
  for (let pass = 0; pass < benchPasses; pass += 1) {
    const render = await reference()
    const small = await stream(4)
    const large = await stream(160)
    passes.push({ render, small, large })
  }
  const least = (read) => Math.min(...passes.map(read))
  const small = least((pass) => pass.small.cpuPerToken)
  const large = least((pass) => pass.large.cpuPerToken)
  const render = least((pass) => pass.render)
  const share = large / render
  const growth = large / small
  console.log(
    `     CPU ms per token: ${small.toFixed(2)} at 4 KB, ${large.toFixed(2)} at 160 KB; reference render ${render.toFixed(1)} ms`,
  )
  check(
    "streaming a 160 KB reply keeps earlier blocks' elements",
    passes.every((pass) => pass.small.blocksKept && pass.large.blocksKept),
  )
  check(
    `a token at 160 KB costs at most ${String(maxShare * 100)}% of the reference render`,
    share <= maxShare,
    `${(share * 100).toFixed(1)}%`,
  )
  check(
    `a token at 160 KB costs at most ${String(maxGrowth)} times one at 4 KB`,
    growth <= maxGrowth,
    `${growth.toFixed(1)} times`,
  )
}

function watchWhenApproveIsPressed() {
  const watch = { appeared: 0, pressed: 0 }
  globalThis.approveWatch = watch
  document.addEventListener(
    "pointerdown",
    (event) => {
      const button = event.target instanceof Element ? event.target.closest("button") : null
      if (button?.textContent?.trim() === "Approve") watch.pressed ||= performance.now()
    },
    { capture: true },
  )
}

// Spec: locator.waitFor polls at up to 500 ms once it has waited a while, so a tap after it can land past the half
// second the request ignores presses; waitForFunction checks on every frame.
async function untilApproveShows(page) {
  await page.waitForFunction(() => {
    const button = [...document.querySelectorAll("button")].find((each) => each.textContent?.trim() === "Approve")
    if (!button?.checkVisibility()) return false
    globalThis.approveWatch.appeared ||= performance.now()
    return true
  })
}

async function checkApproval(page, origin) {
  await open(page, origin)
  await page.evaluate(watchWhenApproveIsPressed)
  await send(page, "Please send the email")
  await untilApproveShows(page)
  const approve = page.getByRole("button", { name: "Approve" })
  await approve.tap()
  const { appeared, pressed } = await page.evaluate(() => globalThis.approveWatch)
  const after = pressed - appeared
  await frames(page, 2)
  check(
    "a press as the request appears is ignored",
    after < 500 && (await approve.getAttribute("aria-busy")) === null && (await approve.count()) === 1,
    `pressed ${String(Math.round(after))} ms after it appeared`,
  )
  await page.getByRole("button", { name: "Change the request" }).tap()
  await page
    .waitForFunction(
      () =>
        [...document.querySelectorAll("button")]
          .find((el) => el.textContent?.trim() === "Approve")
          ?.getAttribute("aria-disabled") === "true",
      undefined,
      { timeout: 2000 },
    )
    .catch(() => {})
  check("a changed request turns Approve off", (await approve.getAttribute("aria-disabled")) === "true")
  await approve.tap({ force: true })
  check("and Approve does nothing", (await page.getByText("Approved: the email is on its way.").count()) === 0)
  // oxlint-disable-next-line eskais/no-fixed-wait -- ToolApproval's 500 ms SETTLE_MS guard ignores Review again right after a revision change
  await page.waitForTimeout(550)
  await page.getByRole("button", { name: "Review again" }).tap()
  // oxlint-disable-next-line eskais/no-fixed-wait -- ToolApproval's 500 ms SETTLE_MS guard ignores Approve right after acknowledging
  await page.waitForTimeout(550)
  await approve.tap()
  await page.getByText("Approved: the email is on its way.").waitFor()
  check("reviewed again, Approve sends", true)
}

async function checkConnection(page, origin) {
  await open(page, origin)
  await page.getByRole("button", { name: "Drop connection" }).tap()
  const separator = page.locator("[data-slot=conversation-separator][data-kind=connection]")
  check("offline shows in the thread", (await separator.getAttribute("data-state")) === "offline")
  await page.getByRole("button", { name: "Reconnect" }).tap()
  check("and back online", (await separator.getAttribute("data-state")) === "reconnected")
  check("one separator for the connection", (await separator.count()) === 1)
}

async function checkKillSwitch(page, origin) {
  await open(page, origin, "&view=stop")
  await page.context().setOffline(true)
  await page.getByRole("button", { name: "Stop everything" }).tap()
  const status = page.locator("[data-slot=kill-switch-status]")
  await page.waitForFunction(() => document.querySelector("[data-slot=kill-switch]")?.dataset.state === "unsent")
  check("offline, the stop says it has NOT arrived", ((await status.textContent()) ?? "").includes("NOT arrived"))
  await page.context().setOffline(false)
  await page.waitForFunction(
    () => document.querySelector("[data-slot=kill-switch]")?.dataset.state === "stopped",
    undefined,
    { timeout: 5000 },
  )
  check("back online, it goes again and the app says stopped", true)
}

async function checkLooks(page, origin, phone) {
  for (const theme of [undefined, "glass", "liquid"]) {
    for (const mode of ["light", "dark"]) {
      for (const view of ["chat", "memory", "stop"]) {
        await open(page, origin, `&view=${view}`)
        await page.evaluate(
          (look) => {
            const html = document.documentElement
            html.classList.toggle("dark", look.mode === "dark")
            html.classList.toggle("light", look.mode !== "dark")
            html.dataset.colorScheme = look.mode
            if (look.theme) html.dataset.theme = look.theme
            else delete html.dataset.theme
          },
          { theme, mode },
        )
        await settleLooks(page)
        if (view === "chat") {
          await send(page, "Please send the email")
          await page.getByRole("button", { name: "Approve" }).waitFor()
          await settleLooks(page)
        }
        await axeClean(page, `${phone.name} ${theme ?? "default"} ${mode} ${view}`)
        if (view === "chat" && phone.name === "390" && theme === undefined)
          await shot(page, `agent-chat-390-${mode}.png`)
      }
    }
  }
  await open(page, origin)
  await page.evaluate(() => (document.documentElement.dir = "rtl"))
  await frames(page)
  check(`${phone.name} rtl: nothing overflows sideways`, (await page.evaluate(geometry)).sideways <= 0)
}

async function withPhonePage(browser, phone, run) {
  const context = await browser.newContext({
    viewport: phone.viewport,
    deviceScaleFactor: 3,
    hasTouch: true,
    isMobile: true,
  })
  const touch = await context.newPage()
  touch.setDefaultTimeout(15_000)
  const errors = []
  touch.on("pageerror", (error) => errors.push(error.message))
  touch.on("console", (message) => message.type() === "error" && errors.push(message.text()))
  try {
    await run(touch)
  } finally {
    await context.close()
  }
  return errors
}

await withShowcaseE2E(
  async ({ e2e, origin, browser }) => {
    const phoneErrors = await Promise.all([
      ...phones.map(async (phone) => ({
        phone,
        errors: await withPhonePage(browser, phone, async (touch) => {
          await checkLayout(touch, origin, phone)
          await checkKeyboard(touch, origin, phone)
          await checkEnter(touch, origin, phone)
          if (phone.name === "390") {
            await checkApproval(touch, origin)
            await checkConnection(touch, origin)
            await checkKillSwitch(touch, origin)
          }
        }),
      })),
      ...phones.map(async (phone) => ({
        phone,
        errors: await withPhonePage(browser, phone, (touch) => checkLooks(touch, origin, phone)),
      })),
      e2e.assertFlows([
        {
          id: "stop",
          autoReset: false,
          run: ({ page }) => checkStop(page, origin),
        },
      ]),
    ])
    for (const phone of phones) {
      const errors = phoneErrors.filter((entry) => entry && entry.phone === phone).flatMap((entry) => entry.errors)
      check(`${phone.name}: no console errors`, errors.length === 0, errors.join("; "))
    }
    await e2e.assertFlows([
      {
        id: "streaming-cost",
        autoReset: false,
        async run({ page }) {
          await page.emulateMedia({ reducedMotion: "reduce" })
          await checkStreamingCost(page, origin)
        },
      },
    ])
  },
  { lanes: 1, freezeFlowAnimations: false, route: "/?harness=1&demo=agent-chat&fast" },
)

if (failures.length > 0) {
  console.error(`\n${String(failures.length)} agent chat check(s) failed`)
  process.exit(1)
}
