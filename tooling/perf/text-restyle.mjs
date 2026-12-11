import { withShowcase } from "../showcase-browser.mjs"

const option = (name, fallback) =>
  process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback
const rounds = Number(option("rounds", 7))
const drop = option("drop", "")
const keep = option("keep", "")
const mutation = option("mutation", "text")
const explain = process.argv.includes("--explain")

const categories = [
  "devtools.timeline",
  "blink.user_timing",
  ...(explain ? ["disabled-by-default-devtools.timeline.invalidationTracking"] : []),
]

function median(values) {
  const sorted = values.toSorted((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]
}

async function trace(cdp, during) {
  const events = []
  const collect = ({ value }) => events.push(...value)
  cdp.on("Tracing.dataCollected", collect)
  await cdp.send("Tracing.start", { traceConfig: { includedCategories: categories }, transferMode: "ReportEvents" })
  await during()
  const done = new Promise((resolve) => cdp.once("Tracing.tracingComplete", resolve))
  await cdp.send("Tracing.end")
  await done
  cdp.off("Tracing.dataCollected", collect)
  return events
}

function restyleBetweenMarks(events) {
  const mark = (name) => events.find((event) => event.name === name)?.ts
  const start = mark("text-restyle-start")
  const end = mark("text-restyle-end")
  const recalcs = events.filter(
    (event) => event.name === "UpdateLayoutTree" && event.ph === "X" && event.ts >= start && event.ts <= end,
  )
  return {
    elements: recalcs.reduce((sum, event) => sum + (event.args?.elementCount ?? 0), 0),
    ms: recalcs.reduce((sum, event) => sum + (event.dur ?? 0), 0) / 1000,
  }
}

function invalidations(events) {
  const counts = new Map()
  for (const event of events) {
    if (!event.name.includes("Invalidation")) continue
    const data = event.args?.data ?? {}
    const node = event.name === "ScheduleStyleInvalidationTracking" ? ` on ${String(data.nodeName).slice(0, 40)}` : ""
    const key = `${event.name}${node} ${data.reason ?? data.changedPseudo ?? ""} ${JSON.stringify(data.invalidationList ?? []).slice(0, 300)}`
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return [...counts].toSorted((a, b) => b[1] - a[1]).slice(0, 25)
}

await withShowcase(async (page) => {
  const cdp = await page.context().newCDPSession(page)
  await page.mouse.move(0, 0)
  const total = await page.evaluate(
    ([dropped, kept]) => {
      if (dropped || kept) {
        const removed = (selector) => (dropped ? new RegExp(dropped).test(selector) : !new RegExp(kept).test(selector))
        const prune = (rules) => {
          for (let index = rules.length - 1; index >= 0; index--) {
            const rule = rules[index]
            if (rule.selectorText !== undefined && removed(rule.selectorText))
              (rule.parentRule ?? rule.parentStyleSheet).deleteRule(index)
            else if (rule.cssRules) prune(rule.cssRules)
          }
        }
        for (const sheet of document.styleSheets) prune(sheet.cssRules)
      }
      return document.getElementsByTagName("*").length
    },
    [drop, keep],
  )
  await page.waitForTimeout(1500)
  const results = []
  for (let round = 0; round < rounds; round++) {
    const events = await trace(cdp, () =>
      page.evaluate(
        ([index, change]) => {
          const leaves = [...document.body.querySelectorAll("p, span, div")].filter(
            (element) =>
              element.childNodes.length === 1 &&
              element.firstChild.nodeType === Node.TEXT_NODE &&
              element.textContent.trim().length > 3,
          )
          const leaf = leaves[Math.floor(leaves.length / 2) + index]
          document.documentElement.getBoundingClientRect()
          performance.mark("text-restyle-start")
          if (change === "data") leaf.firstChild.data += " "
          else if (change === "element") leaf.append(document.createElement("span"))
          else leaf.textContent = `${leaf.textContent} `
          document.documentElement.getBoundingClientRect()
          performance.mark("text-restyle-end")
        },
        [round, mutation],
      ),
    )
    results.push(restyleBetweenMarks(events))
    if (explain && round === 0) for (const [key, count] of invalidations(events)) console.log(count, key)
  }
  const elements = median(results.map((result) => result.elements))
  const ms = median(results.map((result) => result.ms))
  const without = drop ? `, without rules matching /${drop}/` : keep ? `, with only rules matching /${keep}/` : ""
  console.log(
    `${String(total)} elements; one ${mutation} change restyles ${String(elements)} elements in ${ms.toFixed(1)} ms (median of ${String(rounds)})${without}`,
  )
})
