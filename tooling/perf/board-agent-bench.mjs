import { withShowcaseDemo } from "../showcase-browser.mjs"

// Perf: the CPU time of an agent's snapshot and steps on the 200-task AgentTaskBoard, in the board and the table view.
// Needs `bun run build:showcase`. `node tooling/perf/board-agent-bench.mjs [--rounds=9] [--cpu=1]`

const option = (name, fallback) =>
  process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback
const rounds = Number(option("rounds", 9))
const cpu = Number(option("cpu", 1))

const median = (values) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)]

const threadTime = async (cdp) => {
  const { metrics } = await cdp.send("Performance.getMetrics")
  return (metrics.find((entry) => entry.name === "ThreadTime")?.value ?? 0) * 1000
}

async function measure(page, cdp, run, arg) {
  const before = await threadTime(cdp)
  const ok = await page.evaluate(run, arg)
  if (ok !== true) throw new Error(`step failed: ${String(ok)}`)
  return (await threadTime(cdp)) - before
}

async function act(page, cdp, steps) {
  return measure(
    page,
    cdp,
    async (given) => {
      const result = await globalThis.perfAgent.act({ steps: given })
      return result.ok || result.error?.message
    },
    steps,
  )
}

async function bench(page, cdp, scenario) {
  await page.goto(new URL(`/?demo=perf&scenario=${scenario}&agent`, page.url()).href)
  await page.waitForFunction(() => globalThis.perfFixture?.mounted !== undefined, undefined, { timeout: 120_000 })
  await page.waitForTimeout(3500)
  const ids = await page.evaluate(() =>
    [...document.querySelectorAll("[data-task-id]")].map((element) => element.getAttribute("data-task-id")),
  )
  const [first, second] = [...new Set(ids)]
  const costs = { snapshot: [], selectTask: [], deselect: [], filter: [], clearFilter: [] }
  for (let round = 0; round < rounds; round++) {
    costs.snapshot.push(
      await measure(page, cdp, () => {
        globalThis.perfAgent.snapshot()
        return true
      }),
    )
    const id = round % 2 === 0 ? first : second
    costs.selectTask.push(await act(page, cdp, [{ ref: "Agent tasks", action: "selectTask", args: [id] }]))
    costs.deselect.push(await act(page, cdp, [{ ref: "Agent tasks", action: "selectTask", args: [null] }]))
    costs.filter.push(await act(page, cdp, [{ ref: "Agent tasks", action: "filter", args: [{ query: "a" }] }]))
    costs.clearFilter.push(await act(page, cdp, [{ ref: "Agent tasks", action: "filter", args: [{ query: null }] }]))
  }
  return Object.fromEntries(Object.entries(costs).map(([name, values]) => [name, Math.round(median(values))]))
}

await withShowcaseDemo(async (page) => {
  const cdp = await page.context().newCDPSession(page)
  if (cpu > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpu })
  await cdp.send("Performance.enable")
  const rows = {}
  for (const scenario of ["board", "board-table"]) rows[scenario] = await bench(page, cdp, scenario)
  console.log(`CPU ms per agent call, median of ${String(rounds)} at ${String(cpu)}× CPU, 200 tasks`)
  console.table(rows)
})
