import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { chromium, firefox, webkit } from "playwright"

const flag = (name, fallback) => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.split("=")[1] ?? fallback
const cards = Number(flag("cards", "2000"))
const engines = flag("engines", "chromium,firefox,webkit").split(",")
const runs = 5

function bundleMorph() {
  const dir = mkdtempSync(join(tmpdir(), "morph-bench-"))
  const out = join(dir, "morph.js")
  const built = spawnSync(
    "bun",
    ["build", resolve(import.meta.dirname, "../registry/lib/morph.ts"), "--format=esm", `--outfile=${out}`],
    { encoding: "utf8" },
  )
  if (built.status !== 0) throw new Error(built.stderr)
  const source = readFileSync(out, "utf8")
  rmSync(dir, { recursive: true })
  return source.replace(/export\s*\{[^}]*\};?\s*$/, "")
}

const page = (count) => `<!doctype html><html><head><meta charset="utf-8"><style>
body{margin:0;font:14px/20px system-ui;background:#fff}
header{position:sticky;top:0;z-index:1;background:#fff;height:44px}
main{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:8px;padding:16px}
.card{border:1px solid #ddd;border-radius:16px;padding:16px;background:#fff}
.card b{display:block}.card p{margin:4px 0 0}
#detail{position:fixed;inset:0;margin:auto;width:384px;height:300px;padding:24px;border:1px solid #ddd;border-radius:22px;
  background:#fff;box-sizing:border-box;transition:opacity .2s cubic-bezier(.2,0,0,1)}
#detail:popover-open{display:block}
::view-transition-group(*){animation-duration:.3s;animation-timing-function:cubic-bezier(.2,0,0,1)}
</style></head><body><header>Orders</header><main>${Array.from(
  { length: count },
  (_, index) =>
    `<div class="card" id="c${String(index)}"><b>Customer ${String(index)}</b><p>Order #${String(4000 + index)}</p><p>€${String(100 + index)}</p></div>`,
).join(
  "",
)}</main><div id="detail" popover="manual"><h2>Customer</h2><p>Order</p><p>Long content</p></div></body></html>`

const nextFrame = () => new Promise((done) => requestAnimationFrame(() => done(performance.now())))

async function growOnce({ kind, index }) {
  const card = document.getElementById(`c${String(index)}`)
  const detail = document.getElementById("detail")
  const frames = []
  let watching = true
  const watch = (last) => {
    if (!watching) return
    requestAnimationFrame((now) => {
      frames.push(now - last)
      watch(now)
    })
  }
  await new Promise((done) => requestAnimationFrame(done))
  const started = performance.now()
  watch(started)
  let blocked = 0
  let hitDuring = ""
  if (kind === "waapi") {
    detail.showPopover()
    globalThis.morphLib.morphIn(detail, card)
    blocked = performance.now() - started
    // oxlint-disable-next-line eskais/no-fixed-wait -- what a press would hit a third of the way through
    await new Promise((done) => setTimeout(done, 100))
    hitDuring = document.elementFromPoint(10, 10)?.tagName ?? ""
    await Promise.all(detail.getAnimations().map((animation) => animation.finished))
  } else {
    card.style.viewTransitionName = "detail"
    const transition = document.startViewTransition(() => {
      card.style.viewTransitionName = ""
      detail.style.viewTransitionName = "detail"
      detail.showPopover()
    })
    await transition.ready
    blocked = performance.now() - started
    // oxlint-disable-next-line eskais/no-fixed-wait -- what a press would hit a third of the way through
    await new Promise((done) => setTimeout(done, 100))
    hitDuring = document.elementFromPoint(10, 10)?.tagName ?? ""
    await transition.finished
    detail.style.viewTransitionName = ""
  }
  watching = false
  const longest = Math.max(...frames)
  detail.hidePopover()
  return { blocked, longest, hitDuring, slow: frames.filter((gap) => gap > 20).length, count: frames.length }
}

async function closeHalfway({ kind, index }) {
  const card = document.getElementById(`c${String(index)}`)
  const detail = document.getElementById("detail")
  if (kind === "waapi") {
    detail.showPopover()
    globalThis.morphLib.morphIn(detail, card)
    // oxlint-disable-next-line eskais/no-fixed-wait -- halfway through the morph is the point
    await new Promise((done) => setTimeout(done, 150))
    const before = detail.getBoundingClientRect().top
    globalThis.morphLib.morphOut(detail, card)
    const after = detail.getBoundingClientRect().top
    await Promise.all(detail.getAnimations().map((animation) => animation.finished))
    detail.hidePopover()
    return { jump: Math.round(Math.abs(after - before)), skipped: false }
  }
  card.style.viewTransitionName = "detail"
  const first = document.startViewTransition(() => {
    card.style.viewTransitionName = ""
    detail.style.viewTransitionName = "detail"
    detail.showPopover()
  })
  await first.ready
  // oxlint-disable-next-line eskais/no-fixed-wait -- halfway through the transition is the point
  await new Promise((done) => setTimeout(done, 150))
  let skipped = false
  first.finished.then(() => (skipped = performance.now()))
  const second = document.startViewTransition(() => {
    detail.style.viewTransitionName = ""
    detail.hidePopover()
  })
  const askedAt = performance.now()
  await second.finished.catch(() => undefined)
  return { jump: null, skipped: typeof skipped === "number" && skipped - askedAt < 50 }
}

const median = (values) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)]
const round = (value) => Math.round(value * 10) / 10

const morphLib = `${bundleMorph()};globalThis.morphLib={morphIn,morphOut}`
console.log(`${String(cards)} cards, median of ${String(runs)} runs`)
const browsers = { chromium, firefox, webkit }

async function benchEngine(engine) {
  const browser = await browsers[engine].launch(engine === "chromium" ? { channel: "chrome" } : {})
  const tab = await browser.newPage({ viewport: { width: 1100, height: 800 } })
  await tab.setContent(page(cards))
  await tab.addScriptTag({ content: morphLib })
  await tab.evaluate(nextFrame)
  for (const kind of ["waapi", "view-transition"]) {
    const results = []
    for (let run = 0; run < runs; run++) {
      // oxlint-disable-next-line no-await-in-loop -- one transition at a time
      results.push(await tab.evaluate(growOnce, { kind, index: 5 + run }))
    }
    // oxlint-disable-next-line no-await-in-loop -- one transition at a time
    const cut = await tab.evaluate(closeHalfway, { kind, index: 20 })
    console.log(
      [
        engine.padEnd(9),
        kind.padEnd(16),
        `blocked ${String(round(median(results.map((result) => result.blocked)))).padStart(6)} ms`,
        `longest frame ${String(round(median(results.map((result) => result.longest)))).padStart(6)} ms`,
        `hit during: ${results[0].hitDuring}`,
        `slow frames ${results.map((result) => `${String(result.slow)}/${String(result.count)}`).join(" ")}`,
        kind === "waapi"
          ? `interrupt jump ${String(cut.jump)} px`
          : `interrupt skips the first: ${String(cut.skipped)}`,
      ].join("  "),
    )
  }
  await browser.close()
}

for (const engine of engines) {
  // oxlint-disable-next-line no-await-in-loop -- one engine at a time, so they don't compete for the CPU
  await benchEngine(engine)
}
