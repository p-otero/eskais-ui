import { join } from "node:path"

import { launch, openPage, serve } from "./browser.mjs"

const arg = (name, fallback) =>
  process.argv.find((each) => each.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback
const rounds = Number(arg("rounds", 5))
const rates = arg("cpu", "1,4").split(",").map(Number)
const dir = arg("dir", process.env.SHOWCASE_OUT_DIR ?? join("apps", "showcase", "dist"))
const fixtures = { none: "marks-none", marked: "marks" }

function median(values) {
  const sorted = values.toSorted((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]
}

async function mainThread(cdp) {
  const { metrics } = await cdp.send("Performance.getMetrics")
  const read = (name) => metrics.find((metric) => metric.name === name).value * 1000
  return { task: read("TaskDuration"), style: read("RecalcStyleDuration"), layout: read("LayoutDuration") }
}

const nextFrame = (page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => done())))

// Perf: the page is idle once three frames in a row recalculate no style and lay nothing out.
async function quiet(page, cdp) {
  const work = async () => {
    const { metrics } = await cdp.send("Performance.getMetrics")
    const count = (name) => metrics.find((metric) => metric.name === name).value
    return count("RecalcStyleCount") + count("LayoutCount")
  }
  let last = await work()
  for (let frame = 0, still = 0; frame < 120 && still < 3; frame++) {
    await nextFrame(page)
    const now = await work()
    still = now === last ? still + 1 : 0
    last = now
  }
}

async function framesDuring(page, act) {
  await page.evaluate(() => {
    globalThis.benchFrames = []
    const tick = (time) => {
      globalThis.benchFrames.push(time)
      globalThis.benchRaf = requestAnimationFrame(tick)
    }
    globalThis.benchRaf = requestAnimationFrame(tick)
  })
  await act()
  return page.evaluate(() => {
    cancelAnimationFrame(globalThis.benchRaf)
    const gaps = globalThis.benchFrames.slice(1).map((time, index) => time - globalThis.benchFrames[index])
    return gaps.toSorted((a, b) => a - b)[Math.floor(gaps.length * 0.95)] ?? 0
  })
}

async function measure(page, cdp, act) {
  const before = await mainThread(cdp)
  const frame = await framesDuring(page, act)
  await quiet(page, cdp)
  const after = await mainThread(cdp)
  return {
    task: after.task - before.task,
    style: after.style - before.style,
    layout: after.layout - before.layout,
    frame,
  }
}

const interactions = {
  scroll: async (page) => {
    await page.mouse.move(640, 450)
    for (let step = 0; step < 40; step++) {
      await page.mouse.wheel(0, step < 20 ? 160 : -160)
      await nextFrame(page)
    }
  },
  typing: async (page) => {
    for (const key of "the quick brown fox jumps") await page.keyboard.press(key === " " ? "Space" : key)
  },
  hover: async (page) => {
    const boxes = await page.locator("input").evaluateAll((inputs) =>
      inputs.slice(0, 24).map((input) => {
        const { x, y, width, height } = input.getBoundingClientRect()
        return { x: x + width / 2, y: y + height / 2 }
      }),
    )
    for (const { x, y } of boxes) await page.mouse.move(x, y, { steps: 4 })
  },
}

async function run(browser, origin, fixture, cpu) {
  const { page, cdp, context } = await openPage(browser, { cpu })
  await cdp.send("Performance.enable", { timeDomain: "threadTicks" })
  await page.goto(`${origin}?demo=perf&scenario=${fixture}`)
  await page.waitForFunction(() => globalThis.perfFixture?.mounted !== undefined, null, { timeout: 60_000 })
  if (fixture === fixtures.marked) {
    await page.waitForFunction(() => document.querySelectorAll("[data-assistant-mark]").length === 100)
  }
  await page.locator("input").nth(10).focus()
  await quiet(page, cdp)
  const results = {}
  for (const [name, act] of Object.entries(interactions)) results[name] = await measure(page, cdp, () => act(page))
  await context.close()
  return results
}

const server = await serve(dir)
const browser = await launch()
const table = []
try {
  for (const cpu of rates) {
    const runs = { none: [], marked: [] }
    for (let round = 0; round < rounds; round++) {
      const order = round % 2 === 0 ? ["none", "marked"] : ["marked", "none"]
      for (const name of order) runs[name].push(await run(browser, server.origin, fixtures[name], cpu))
    }
    for (const interaction of Object.keys(interactions)) {
      for (const name of ["none", "marked"]) {
        const of = (key) => median(runs[name].map((result) => result[interaction][key]))
        table.push({
          cpu: `${String(cpu)}x`,
          interaction,
          rings: name === "marked" ? 100 : 0,
          "main ms": of("task").toFixed(1),
          "style ms": of("style").toFixed(1),
          "layout ms": of("layout").toFixed(1),
          "p95 frame ms": of("frame").toFixed(1),
        })
      }
    }
  }
} finally {
  await browser.close()
  await server.close()
}
console.table(table)
