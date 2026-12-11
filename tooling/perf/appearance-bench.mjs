import { withShowcase } from "../showcase-browser.mjs"

const rounds = Number(process.argv.find((arg) => arg.startsWith("--rounds="))?.slice("--rounds=".length) ?? 7)
const window = 1000
const theme = (name) => (page) =>
  page.getByRole("radiogroup", { name: "Theme", exact: true }).getByRole("radio", { name, exact: true })
const darkMode = (page) => page.getByRole("button", { name: "Dark mode" })
const switches = [
  ["compact", theme("Compact")],
  ["default", theme("Default")],
  ["dark", darkMode],
  ["light", darkMode],
]

function median(values) {
  const sorted = values.toSorted((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]
}

async function mainThread(cdp) {
  const { metrics } = await cdp.send("Performance.getMetrics")
  const read = (name) => metrics.find((metric) => metric.name === name).value * 1000
  return { style: read("RecalcStyleDuration"), layout: read("LayoutDuration"), task: read("TaskDuration") }
}

async function measure(cdp, page, during) {
  const before = await mainThread(cdp)
  const extra = await during()
  await page.waitForTimeout(window)
  const after = await mainThread(cdp)
  return {
    style: after.style - before.style,
    layout: after.layout - before.layout,
    task: after.task - before.task,
    ...extra,
  }
}

// Perf: the home page keeps a few animations running, so idle isn't zero: wait until two idle windows agree, then
// subtract the second one.
async function settle(cdp, page) {
  let previous = await measure(cdp, page, async () => ({}))
  for (let attempt = 0; attempt < 30; attempt++) {
    const idle = await measure(cdp, page, async () => ({}))
    if (Math.abs(idle.style - previous.style) < 15 && idle.style < 150) return idle
    previous = idle
  }
  throw new Error("The page never settled")
}

await withShowcase(async (page) => {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send("Performance.enable", { timeDomain: "threadTicks" })
  await page.evaluate(() => {
    globalThis.transitionRuns = 0
    addEventListener("transitionrun", () => globalThis.transitionRuns++, { capture: true })
  })
  await page.mouse.move(0, 0)
  const results = Object.fromEntries(switches.map(([name]) => [name, []]))
  for (let round = 0; round < rounds; round++) {
    for (const [name, locate] of switches) {
      const control = locate(page)
      await control.scrollIntoViewIfNeeded()
      const idle = await settle(cdp, page)
      await page.evaluate(() => (globalThis.transitionRuns = 0))
      const result = await measure(cdp, page, async () => ({
        frame: await control.evaluate(
          (element) =>
            new Promise((done) => {
              const start = performance.now()
              element.click()
              requestAnimationFrame(() => setTimeout(() => done(performance.now() - start)))
            }),
        ),
      }))
      for (const key of ["style", "layout", "task"]) result[key] -= idle[key]
      result.transitions = await page.evaluate(() => globalThis.transitionRuns)
      results[name].push(result)
    }
  }
  console.log(
    `${String(rounds)} rounds on the showcase home page, medians over ${String(window)} ms after the click, idle subtracted:`,
  )
  for (const [name, list] of Object.entries(results)) {
    const of = (key) => median(list.map((result) => result[key]))
    console.log(
      `${name.padEnd(8)} style ${of("style").toFixed(0).padStart(5)} ms, layout ${of("layout").toFixed(0).padStart(4)} ms, main thread ${of("task").toFixed(0).padStart(5)} ms, click to frame ${of("frame").toFixed(0).padStart(4)} ms, transitions ${String(of("transitions"))}`,
    )
  }
})
