/* oxlint-disable no-await-in-loop -- each pointer move waits for the frame the one before painted */
import { withShowcaseE2E } from "./showcase-browser.mjs"

// Perf: a pointer move's work, from the move to the end of the frame that paints it, fits in one frame. It's the main
// thread's CPU time, not the wall clock, which a loaded runner stretches with waits that aren't the page's; and since
// load only ever adds to it, each move counts the least of a few passes over the same path from the same state.
const moveWorkP95Ms = 16
const passes = 3
// Spec: waits for a load scale with the CPU slowdown CHECK_CPU_THROTTLE applies, as the page's default timeout does.
const cpuRate = Math.max(1, Number(process.env.CHECK_CPU_THROTTLE ?? 1))

const percentile = (values, p) => {
  const sorted = values.toSorted((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] ?? 0
}
const summary = (values) =>
  `p50 ${percentile(values, 50).toFixed(1)} ms, p95 ${percentile(values, 95).toFixed(1)} ms (n=${String(values.length)})`

function expect(condition, message) {
  if (!condition) throw new Error(message)
}

const nextFrame = (page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => setTimeout(done, 0))))

async function open(page, harness, demo) {
  await page.emulateMedia({ reducedMotion: "no-preference" })
  await page.goto(new URL(`/?demo=${demo}`, page.url()).href)
  await page.waitForFunction(() => window.instrumentProbe !== undefined)
  await harness.settleAnimations({ fonts: false })
}

const paints = (page) => page.evaluate(() => window.instrumentProbe.paints.length)
const clearPaints = (page) => page.evaluate(() => (window.instrumentProbe.paints.length = 0))
const act = (page, ref, action, args = []) =>
  page.evaluate((step) => window.instrumentProbe.agent.act({ steps: [step] }), { ref, action, args })

// Spec: a slow runner draws fewer frames in a fixed time, so painting every frame is counted against the page's own
// next frames, however long they take.
const paintsOverFrames = (page, frames) =>
  page.evaluate(
    (count) =>
      new Promise((done) => {
        window.instrumentProbe.paints.length = 0
        let seen = 0
        const tick = () => {
          if (seen === count) done({ frames: seen, paints: window.instrumentProbe.paints.length })
          else {
            seen += 1
            requestAnimationFrame(tick)
          }
        }
        requestAnimationFrame(tick)
      }),
    frames,
  )

async function paintsStop(page) {
  await page.evaluate(
    () =>
      new Promise((done) => {
        let seen = window.instrumentProbe.paints.length
        let quiet = 0
        const tick = () => {
          const now = window.instrumentProbe.paints.length
          quiet = now === seen ? quiet + 1 : 0
          seen = now
          if (quiet >= 3) done()
          else requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
      }),
  )
}

async function styleWorkWhileIdle(page, harness, client, idleStarts = async () => {}) {
  await harness.settleAnimations({ fonts: false })
  await paintsStop(page)
  const metric = async () => {
    const { metrics } = await client.send("Performance.getMetrics")
    const value = (name) => metrics.find((entry) => entry.name === name)?.value ?? 0
    return value("RecalcStyleCount") + value("LayoutCount")
  }
  // Spec: rAF-driven glides (like useSafeDialTurn) write CSS custom properties outside document.getAnimations();
  // wait until style/layout counts stay quiet for 3 consecutive frames before starting the 2 s idle window.
  let previous = await metric()
  let quiet = 0
  for (let frame = 0; frame < 60 && quiet < 3; frame += 1) {
    await harness.nextFrame()
    const now = await metric()
    quiet = now === previous ? quiet + 1 : 0
    previous = now
  }
  await idleStarts()
  const before = await metric()
  // oxlint-disable-next-line eskais/no-fixed-wait -- observation window: asserts 0 style recalcs and layouts over 2 s while idle
  await page.waitForTimeout(2000)
  return (await metric()) - before
}

const threadTime = async (client) => {
  const { metrics } = await client.send("Performance.getMetrics")
  return (metrics.find((entry) => entry.name === "ThreadTime")?.value ?? 0) * 1000
}

async function dragMeasured(page, client, [from, ...path]) {
  const work = []
  await page.mouse.move(...from)
  await page.mouse.down()
  for (const point of path) {
    const before = await threadTime(client)
    await page.mouse.move(...point)
    await nextFrame(page)
    work.push((await threadTime(client)) - before)
  }
  await page.mouse.up()
  return work
}

async function workPerMove(page, client, path, reset) {
  const least = []
  for (let pass = 0; pass < passes; pass++) {
    if (pass > 0) await reset()
    const work = await dragMeasured(page, client, path)
    work.forEach((ms, move) => (least[move] = Math.min(least[move] ?? ms, ms)))
  }
  return least
}

// Spec: the time's input changes in the commit that starts the sun's glide, so once it shows the new time, the stage's
// data-gliding says whether the sun is still on its way.
async function sunSettlesAt(page, sun, value, { changed = false } = {}) {
  await page.waitForFunction(
    ([input, minutes, away]) => (away ? input.value !== minutes : input.value === minutes),
    [await sun.elementHandle(), value, changed],
  )
  await page.locator('[data-slot="sun-arc-stage"]:not([data-gliding])').waitFor({ timeout: 15_000 * cpuRate })
}

const recordGlides = (page) =>
  page.evaluate(() => {
    const stage = document.querySelector('[data-slot="sun-arc-stage"]')
    window.sunGlides = 0
    new MutationObserver(() => {
      if (stage.hasAttribute("data-gliding")) window.sunGlides += 1
    }).observe(stage, { attributes: true, attributeFilter: ["data-gliding"] })
  })
const glides = (page) => page.evaluate(() => window.sunGlides)

const line = (from, to, steps) =>
  Array.from({ length: steps + 1 }, (_, step) => [
    from[0] + ((to[0] - from[0]) * step) / steps,
    from[1] + ((to[1] - from[1]) * step) / steps,
  ])

async function sunArc(page, harness, client) {
  await open(page, harness, "sun-arc")
  const sun = page.getByRole("slider", { name: "Time" })
  const stage = await page.locator('[data-slot="sun-arc-stage"]').boundingBox()
  const thumb = await page.locator('[data-slot="sun-arc-stage"] [data-slot="slider-thumb"]').boundingBox()
  const at = [thumb.x + thumb.width / 2, thumb.y + thumb.height / 2]
  for (const rate of [1, 4]) {
    await client.send("Emulation.setCPUThrottlingRate", { rate })
    const back = () => dragMeasured(page, client, line([stage.x + stage.width * 0.3, at[1]], at, 20))
    await clearPaints(page)
    const moves = await workPerMove(page, client, line(at, [stage.x + stage.width * 0.3, at[1]], 60), async () => {
      await back()
      await clearPaints(page)
    })
    console.log(
      `sun-arc CPU ×${String(rate)} drag: ${String(await paints(page))} paints; work per move ${summary(moves)}`,
    )
    // Spec: CPU throttling stretches the main thread's own time too, so the budget holds at 1x; 4x only reports.
    if (rate === 1) expect(percentile(moves, 95) <= moveWorkP95Ms, "A sun-arc drag takes over 16 ms of work to a frame")
    await back()
  }
  await client.send("Emulation.setCPUThrottlingRate", { rate: cpuRate })

  await recordGlides(page)
  await clearPaints(page)
  await page.getByRole("button", { name: /Sunset/ }).click()
  await sunSettlesAt(page, sun, "1085")
  const glide = await paints(page)
  console.log(`sun-arc: Sunset glides in ${String(glide)} paints`)
  expect((await glides(page)) === 1 && glide >= 1, "A preset should glide the sun")

  const stepped = await act(page, "Meeting time", "setTime", ["09:30"])
  expect(stepped.ok && (await sun.inputValue()) === "570", "An agent's setTime should move the sun to 9:30")
  await sunSettlesAt(page, sun, "570")
  await clearPaints(page)
  // oxlint-disable-next-line eskais/no-fixed-wait -- observation window: asserts 0 paints over 2 s while idle
  await page.waitForTimeout(2000)
  expect((await paints(page)) === 0, "The sun arc paints while idle")

  await page.emulateMedia({ reducedMotion: "reduce" })
  await clearPaints(page)
  const glidesBefore = await glides(page)
  await page.getByRole("button", { name: /Solar noon/ }).click()
  await page.waitForFunction((input) => input.value !== "570", await sun.elementHandle())
  await nextFrame(page)
  const jump = { paints: await paints(page), glides: (await glides(page)) - glidesBefore }
  expect(jump.paints === 1 && jump.glides === 0, `Reduced motion should jump in one paint: ${JSON.stringify(jump)}`)

  const touch = await page
    .locator('[data-slot="sun-arc-stage"] [data-slot="slider-thumb"]')
    .evaluate((element) => getComputedStyle(element).touchAction)
  expect(touch === "none", "The sun should take touches from page scrolling")
  console.log("sun-arc: ok")
}

async function sunArcPhoto(page, harness, client) {
  await open(page, harness, "sun-arc&mode=photo")
  await page.locator('[data-slot="sun-arc-photo"][data-masked]').waitFor({ timeout: 15_000 * cpuRate })
  const sun = page.getByRole("slider", { name: "Time" })
  const stageOf = () => page.locator('[data-slot="sun-arc-stage"]')
  expect(
    await page.getByRole("slider", { name: "Heading" }).isVisible(),
    "A photo without a heading should open the calibration",
  )
  const calibrated = await act(page, "Meeting time", "calibrate", [82, 67])
  expect(calibrated.ok, `An agent's calibrate should point the photo: ${calibrated.error?.message ?? ""}`)
  await act(page, "Meeting time", "setTime", ["06:20"])
  await sunSettlesAt(page, sun, "380")
  expect((await stageOf().getAttribute("data-sun-out")) === null, "At 6:20 facing east the sun should be in the photo")
  await act(page, "Meeting time", "setTime", ["12:00"])
  await sunSettlesAt(page, sun, "720")
  console.log(`sun-arc photo: at noon the sun is out by the ${String(await stageOf().getAttribute("data-sun-out"))}`)
  expect((await stageOf().getAttribute("data-sun-out")) !== null, "At noon the sun is overhead, out of the photo")

  // Spec: under reduced motion the sun jumps in the commit that sets the time, so each pass starts where the sun is.
  const backToDawn = async () => {
    await page.emulateMedia({ reducedMotion: "reduce" })
    await act(page, "Meeting time", "setTime", ["06:20"])
    await sunSettlesAt(page, sun, "380")
    await page.emulateMedia({ reducedMotion: "no-preference" })
  }
  await backToDawn()
  const thumb = await page.locator('[data-slot="sun-arc-stage"] [data-slot="slider-thumb"]').boundingBox()
  const from = [thumb.x + thumb.width / 2, thumb.y + thumb.height / 2]
  const before = Number(await sun.inputValue())
  const moves = await workPerMove(page, client, line(from, [from[0] + 10, from[1] - 120], 30), backToDawn)
  const after = Number(await sun.inputValue())
  console.log(
    `sun-arc photo drag up the arc: ${String(before)} to ${String(after)} min; work per move ${summary(moves)}`,
  )
  expect(after > before, "Dragging the sun up its morning arc should move later")
  expect(percentile(moves, 95) <= moveWorkP95Ms, "A photo sun drag takes over 16 ms of work to a frame")

  await sun.focus()
  for (let press = 0; press < 6; press++) await page.keyboard.press("PageUp")
  await page.locator('[data-slot="sun-arc-stage"]:not([data-gliding])').waitFor({ timeout: 15_000 * cpuRate })
  await harness.settleAnimations({ fonts: false })
  await clearPaints(page)
  const idle = await styleWorkWhileIdle(page, harness, client)
  console.log(
    `sun-arc photo: idle for 2 s, ${String(await paints(page))} paints, ${String(idle)} style recalcs and layouts`,
  )
  expect((await paints(page)) === 0 && idle === 0, "The photo sun arc works while idle")

  await page.emulateMedia({ reducedMotion: "reduce" })
  await clearPaints(page)
  const beforeSunset = await sun.inputValue()
  await page.getByRole("button", { name: /Sunset/ }).click()
  await sunSettlesAt(page, sun, beforeSunset, { changed: true })
  await nextFrame(page)
  expect((await paints(page)) === 1, `Reduced motion should jump in one paint, not ${String(await paints(page))}`)

  expect((await page.locator('[data-slot="sun-arc-clouds"]').count()) === 0, "Clouds should be off by default")
  await page.getByRole("switch", { name: "Keep clouds" }).click()
  await page.locator('[data-slot="sun-arc-clouds"]').waitFor({ timeout: 15_000 * cpuRate })
  const windows = await page.locator('[data-slot="sun-arc-photo"] [data-light="windows"]').count()
  console.log(`sun-arc photo: clouds kept, window glow ${windows > 0 ? "on" : "found no windows"}`)
  await harness.settleAnimations({ fonts: false })
  await clearPaints(page)
  const cloudsIdle = await styleWorkWhileIdle(page, harness, client)
  expect((await paints(page)) === 0 && cloudsIdle === 0, "The photo with its clouds works while idle")
  console.log("sun-arc photo: ok")
}

async function mixer(page, harness, client) {
  await open(page, harness, "mixer")
  const faders = ["Sales", "Support", "Product", "Brand"]
  const values = () => Promise.all(faders.map((name) => page.getByRole("slider", { name }).inputValue().then(Number)))
  const cap = await page.locator('[data-slot="mixer-fader"] [data-slot="slider-thumb"]').first().boundingBox()
  const from = [cap.x + cap.width / 2, cap.y + cap.height / 2]
  const moves = await workPerMove(page, client, line(from, [from[0], from[1] - 80], 40), () =>
    open(page, harness, "mixer"),
  )
  console.log(`mixer drag: work per move ${summary(moves)}`)
  expect(percentile(moves, 95) <= moveWorkP95Ms, "A mixer drag takes over 16 ms of work to a frame")
  const after = await values()
  expect(after.reduce((sum, value) => sum + value, 0) === 100, `The channels should sum to 100, not ${after.join("+")}`)
  expect(after[0] > 35 && after[3] === 15, `Sales should rise and locked Brand stay at 15: ${after.join(", ")}`)

  const refused = await act(page, "Budget split", "setChannel", ["sales", 95])
  expect(!refused.ok && refused.error.message.includes("at most 85"), "setChannel past the locks should fail with why")
  const set = await act(page, "Budget split", "setChannel", ["support", 40])
  expect(set.ok && (await values())[1] === 40, "An agent's setChannel should move Support to 40")

  const idle = await styleWorkWhileIdle(page, harness, client)
  console.log(`mixer: idle for 2 s, ${String(idle)} style recalcs and layouts`)
  expect(idle === 0, "The mixer restyles while idle")
  console.log("mixer: ok")
}

async function safeDial(page, harness, client) {
  await open(page, harness, "safe-dial")
  const code = page.getByRole("textbox", { name: "Combination" })
  const dial = await page.locator('[data-slot="safe-dial-dial"]').boundingBox()
  const centre = [dial.x + dial.width / 2, dial.y + dial.height / 2]
  const radius = dial.width * 0.4
  const point = (degrees) => [
    centre[0] + Math.cos((degrees * Math.PI) / 180) * radius,
    centre[1] + Math.sin((degrees * Math.PI) / 180) * radius,
  ]
  const moves = await workPerMove(
    page,
    client,
    Array.from({ length: 31 }, (_, step) => point(-90 + step * 3)),
    () => open(page, harness, "safe-dial"),
  )
  console.log(`safe-dial drag: work per move ${summary(moves)}`)
  expect(percentile(moves, 95) <= moveWorkP95Ms, "A safe-dial drag takes over 16 ms of work to a frame")
  expect((await code.inputValue()) === "270425", `A quarter turn should enter 25, not ${await code.inputValue()}`)

  await page.getByRole("slider", { name: "Dial" }).focus()
  await page.keyboard.press("Backspace")
  await page.keyboard.press("ArrowLeft")
  await page.keyboard.press("Enter")
  expect(
    (await code.inputValue()) === "270424",
    `Backspace then ← and Enter should give 270424, not ${await code.inputValue()}`,
  )

  const entered = await act(page, "Vault combination", "enter", ["11-22-33-44"])
  expect(entered.ok && (await code.inputValue()) === "11223344", "An agent's enter should fill the code")
  const refused = await act(page, "Vault combination", "enter", ["11-22"])
  expect(!refused.ok && refused.error.message.includes("takes 4 numbers"), "A short code should fail with why")

  await page.getByRole("slider", { name: "Dial" }).blur()
  const idle = await styleWorkWhileIdle(page, harness, client)
  console.log(`safe-dial: idle for 2 s, ${String(idle)} style recalcs and layouts`)
  expect(idle === 0, "The safe dial restyles while idle")
  console.log("safe-dial: ok")
}

const dialBox = (page) => page.locator('[data-slot="safe-dial-dial"]').boundingBox()

async function holdWorker(page, name) {
  const { promise: held, resolve: release } = Promise.withResolvers()
  const pattern = new RegExp(`${name}-worker`)
  await page.route(pattern, async (route) => {
    await held
    await route.continue()
  })
  return async () => {
    release()
    await page.unroute(pattern, { behavior: "wait" })
  }
}

const watchShifts = (root) => {
  window.layoutShifts = 0
  const inside = (node) => node instanceof Element && node.closest(root) !== null
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      if (!entry.hadRecentInput && entry.sources.some((source) => inside(source.node)))
        window.layoutShifts += entry.value
    }
  }).observe({ type: "layout-shift", buffered: true })
}

async function turnDialTo(page, harness, from, to) {
  const dial = await dialBox(page)
  const at = (number) => {
    const angle = ((number * 3.6 - 90) * Math.PI) / 180
    return [
      dial.x + dial.width / 2 + Math.cos(angle) * dial.width * 0.4,
      dial.y + dial.height / 2 + Math.sin(angle) * dial.height * 0.4,
    ]
  }
  const code = page.getByRole("textbox", { name: "Combination" })
  const beforeCode = await code.inputValue()
  await page.mouse.move(...at(0))
  await page.mouse.down()
  for (let step = 1; step <= 12; step++) {
    await page.mouse.move(...at(((to - from) * step) / 12))
    await nextFrame(page)
  }
  await page.mouse.up()
  await page.waitForFunction(
    ([input, previous]) => input.value !== previous,
    [await code.elementHandle(), beforeCode],
    { timeout: 5000 * cpuRate },
  )
  await harness.nextFrame(2)
}

async function safeVaultLoading(page, harness) {
  const release = await holdWorker(page, "safe-vault")
  await open(page, harness, "safe-vault")
  await page.evaluate(watchShifts, '[data-slot="safe-vault-stage"]')
  const vault = page.locator('[data-slot="safe-vault"]')
  expect((await vault.getAttribute("data-vault")) === "pending", "Until its first frame the vault should be pending")
  const drawn = await page.evaluate(() =>
    ["bezel", "index", "steel", "rotor"].filter(
      (part) => getComputedStyle(document.querySelector(`[data-slot="safe-dial-${part}"]`)).opacity !== "0",
    ),
  )
  expect(drawn.length === 0, `No part of the drawn dial should show before the 3D safe: ${drawn.join(", ")}`)
  const before = await dialBox(page)
  const dial = page.getByRole("slider", { name: "Dial" })
  await dial.focus()
  await page.keyboard.press("ArrowRight")
  await turnDialTo(page, harness, 1, 27)
  expect(
    (await page.getByRole("textbox", { name: "Combination" }).inputValue()) === "27",
    "The dial should turn and enter a number while the 3D safe loads",
  )
  await release()
  await page.locator('[data-vault="3d"]').waitFor({ timeout: 20_000 * cpuRate })
  await harness.settleAnimations({ fonts: false })
  const after = await dialBox(page)
  const moved = Math.max(...["x", "y", "width", "height"].map((side) => Math.abs(after[side] - before[side])))
  const shifts = await page.evaluate(() => window.layoutShifts)
  console.log(`safe-vault: the 3D safe came with the dial ${moved.toFixed(2)} px from its place, CLS ${String(shifts)}`)
  expect(moved < 1 && shifts === 0, "The dial should keep its place when the 3D safe comes")
  expect(await dial.evaluate((input) => input === document.activeElement), "Focus should survive the 3D safe's arrival")
  for (const [from, to] of [
    [27, 46],
    [46, 13],
    [13, 33],
  ])
    await turnDialTo(page, harness, from, to)
  expect((await vault.getAttribute("data-status")) === "unlocked", "Turning the dial to the combination should unlock")
  const swinging = await page.locator('[data-slot="safe-vault-contents"]').getAttribute("inert")
  expect(swinging !== null, "The door should swing open after the code is dialled")
  await page.locator('[data-slot="safe-vault"][data-open]').waitFor()

  const releaseAgain = await holdWorker(page, "safe-vault")
  await open(page, harness, "safe-vault")
  await page.getByRole("slider", { name: "Dial" }).focus()
  await page.keyboard.type("27461333")
  expect((await vault.getAttribute("data-status")) === "unlocked", "A code should unlock while the 3D safe loads")
  expect((await vault.getAttribute("data-open")) === null, "An unlock should wait for the 3D safe to show it")
  await releaseAgain()
  await page.locator('[data-vault="3d"]').waitFor({ timeout: 20_000 * cpuRate })
  const opening = await vault.getAttribute("data-open")
  await page.locator('[data-slot="safe-vault"][data-open]').waitFor()
  expect(opening === null, "A code entered while it loads should play the opening once the 3D safe shows")

  await open(page, harness, "safe-vault")
  await page.locator('[data-vault="3d"]').waitFor({ timeout: 20_000 * cpuRate })
  await page.getByRole("button", { name: "Open it" }).click()
  await page.locator('[data-slot="safe-vault"][data-open]').waitFor()
  await page.getByRole("button", { name: "Close it" }).click()
  console.log("safe-vault: loading, dialled and early codes ok")
}

async function withoutWebGL(page) {
  await page.goto(new URL("/?demo=safe-vault", page.url()).href)
  await page.locator('[data-vault="drawn"]').waitFor()
  await page.goto(new URL("/?demo=vinyl-scrubber", page.url()).href)
  await page.locator('[data-vinyl="drawn"] [data-slot="vinyl-record"]').waitFor()
  console.log("without WebGL: the drawings show")
}

async function safeVault(page, harness, client) {
  await open(page, harness, "safe-vault")
  const vault = page.locator('[data-slot="safe-vault"]')
  const code = page.getByRole("textbox", { name: "Combination" })
  const contents = page.locator('[data-slot="safe-vault-contents"]')
  await page.waitForFunction(
    () => document.querySelector('[data-slot="safe-vault"]')?.dataset.vault === "3d",
    undefined,
    {
      timeout: 20_000 * cpuRate,
    },
  )
  const loaded = await page.evaluate(() => performance.getEntriesByType("resource").map((entry) => entry.name))
  const inWorker = loaded.some((name) => name.includes("safe-vault-worker"))
  console.log(`safe-vault: the safe draws ${inWorker ? "in its worker" : "on the page"}`)
  expect(inWorker && !loaded.some((name) => name.includes("safe-vault-runner")), "The safe should draw in its worker")

  const dial = await dialBox(page)
  const stage = await page.locator('[data-slot="safe-vault-stage"]').boundingBox()
  expect(dial.height > stage.height * 0.6, "Locked, the dial should take most of the stage's height")
  const centre = [dial.x + dial.width / 2, dial.y + dial.height / 2]
  const radius = dial.width * 0.4
  const point = (degrees) => [
    centre[0] + Math.cos((degrees * Math.PI) / 180) * radius,
    centre[1] + Math.sin((degrees * Math.PI) / 180) * radius,
  ]
  const moves = await workPerMove(
    page,
    client,
    Array.from({ length: 31 }, (_, step) => point(-90 + step * 3)),
    async () => {
      await open(page, harness, "safe-vault")
      await page.locator('[data-vault="3d"]').waitFor({ timeout: 20_000 * cpuRate })
    },
  )
  console.log(`safe-vault drag on the 3D dial: work per move ${summary(moves)}`)
  expect(percentile(moves, 95) <= moveWorkP95Ms, "A drag on the 3D dial takes over 16 ms of work to a frame")
  expect(
    (await code.inputValue()) === "25",
    `A quarter turn of the 3D dial should enter 25, not ${await code.inputValue()}`,
  )

  const denied = await act(page, "Vault", "enter", ["11-22-33-44"])
  expect(denied.ok, "An agent's wrong code should still enter")
  expect((await vault.getAttribute("data-status")) === "denied", "A wrong code should be denied")
  await page.locator('[data-slot="safe-vault"][data-status="locked"]').waitFor({ timeout: 5000 * cpuRate })
  expect(
    (await code.inputValue()) === "" && (await vault.getAttribute("data-status")) === "locked",
    "A denied code should clear and lock again once the dial has shaken",
  )

  // Spec: the door starts to swing as the vault unlocks, so the contents are judged at that moment, whenever it comes.
  await page.evaluate(() => {
    const root = document.querySelector('[data-slot="safe-vault"]')
    window.vaultAtUnlock = null
    new MutationObserver((_, observer) => {
      if (root.dataset.status !== "unlocked") return
      const shown = root.querySelector('[data-slot="safe-vault-contents"]')
      window.vaultAtUnlock = { open: root.hasAttribute("data-open"), inert: shown?.hasAttribute("inert") ?? null }
      observer.disconnect()
    }).observe(root, { attributes: true, subtree: true, childList: true })
  })
  const started = Date.now()
  const entered = await act(page, "Vault", "enter", ["27-46-13-33"])
  expect(entered.ok, "An agent's enter should unlock the vault")
  const atUnlock = await page.evaluate(() => window.vaultAtUnlock)
  expect(
    atUnlock?.open === false && atUnlock.inert !== false,
    `The contents should stay inert while the door swings: ${JSON.stringify(atUnlock)}`,
  )
  await page.waitForFunction(() => !document.querySelector('[data-slot="safe-vault-contents"]')?.hasAttribute("inert"))
  console.log(`safe-vault: open in ${String(Date.now() - started)} ms`)
  const copy = page.getByRole("button", { name: "Copy" })
  const hit = await copy.evaluate((button) => {
    const box = button.getBoundingClientRect()
    return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)?.closest("button") === button
  })
  expect(hit, "The plaque's Copy button should be hit where it shows, through the plaque's transform")
  await copy.click()
  expect((await page.getByRole("button", { name: "Copied" }).count()) === 1, "A click on the plaque should press Copy")

  await page.evaluate(() => {
    window.vaultFrames = 0
    const original = window.requestAnimationFrame.bind(window)
    window.requestAnimationFrame = (callback) =>
      original((time) => {
        window.vaultFrames += 1
        callback(time)
      })
  })
  // Spec: the plaque follows the door until the door's motion ends, a frame or two after the contents open on a slow
  // runner, so frames are counted from where idle starts, as the restyles are.
  const idle = await styleWorkWhileIdle(page, harness, client, () => page.evaluate(() => (window.vaultFrames = 0)))
  const frames = await page.evaluate(() => window.vaultFrames)
  console.log(`safe-vault: open and idle for 2 s, ${String(frames)} frames, ${String(idle)} style recalcs and layouts`)
  expect(frames === 0 && idle === 0, "The open vault works while idle")

  await act(page, "Lock", "press")
  const closing = await contents.evaluate((region) => ({
    shown: !region.hidden && (region.textContent ?? "").includes("esk_demo_"),
    reachable: !region.hasAttribute("inert") || region.getAttribute("aria-hidden") !== "true",
  }))
  const agentSeesCopy = await page.evaluate(() =>
    window.instrumentProbe.agent.snapshot().some((entry) => !entry.offPage && /^Cop(y|ied)$/.test(entry.label ?? "")),
  )
  expect(
    closing.shown && !closing.reachable && !agentSeesCopy,
    `Locking should leave the contents on the plaque, out of reach of people and agents: ${JSON.stringify(closing)}`,
  )
  await page.getByText("esk_demo_").waitFor({ state: "detached", timeout: 10_000 * cpuRate })
  expect((await page.getByText("esk_demo_").count()) === 0, "The contents should leave the page once the door shuts")

  await page.emulateMedia({ reducedMotion: "reduce" })
  await act(page, "Vault", "enter", ["27-46-13-33"])
  await page.waitForFunction(
    () => !document.querySelector('[data-slot="safe-vault-contents"]')?.hasAttribute("inert"),
    undefined,
    { timeout: 1000 * cpuRate },
  )
  expect((await contents.getAttribute("inert")) === null, "Under reduced motion the vault should open at once")
  await act(page, "Lock", "press")
  console.log("safe-vault: ok")
}

async function vinylLoading(page, harness) {
  const release = await holdWorker(page, "vinyl-scrubber")
  await open(page, harness, "vinyl-scrubber")
  await page.evaluate(watchShifts, '[data-slot="vinyl-turntable"]')
  expect(
    (await page.locator('[data-slot="vinyl-drawing"]').count()) === 0,
    "The drawn turntable shows before the 3D one",
  )
  const position = page.getByRole("slider", { name: "Position" })
  await position.focus()
  const before = Number(await position.inputValue())
  await page.keyboard.press("ArrowRight")
  expect(Number(await position.inputValue()) > before, "The timeline should move while the 3D turntable loads")
  await release()
  await page.locator('[data-vinyl="3d"]').waitFor({ timeout: 20_000 * cpuRate })
  await harness.settleAnimations({ fonts: false })
  expect((await page.evaluate(() => window.layoutShifts)) === 0, "The 3D turntable moves the layout when it comes")
  expect(await position.evaluate((input) => input === document.activeElement), "Focus should survive the 3D turntable")
  console.log("vinyl: loading ok")
}

async function vinyl(page, harness) {
  await open(page, harness, "vinyl-scrubber")
  // Spec: playback is measured on the 3D turntable; while it loads, the poster has no frames to count.
  await page.locator('[data-vinyl="3d"]').waitFor({ timeout: 20_000 * cpuRate })
  const position = page.getByRole("slider", { name: "Position" })
  const play = page.getByRole("button", { name: "Play" })
  await clearPaints(page)
  await play.click()
  await page.waitForFunction(() => window.instrumentProbe.paints.length > 0)
  const playing = await paintsOverFrames(page, 30)
  console.log(`vinyl: playback, ${String(playing.paints)} paints in ${String(playing.frames)} frames`)
  expect(playing.paints >= playing.frames, "The record should turn every frame while it plays")
  await play.click()
  await paintsStop(page)
  await clearPaints(page)
  // oxlint-disable-next-line eskais/no-fixed-wait -- observation window: asserts 0 paints over 2 s while paused
  await page.waitForTimeout(2000)
  expect((await paints(page)) === 0, "The vinyl scrubber paints while paused")

  const turntable = page.locator('[data-slot="vinyl-turntable"]')
  await page.locator('[data-vinyl="3d"], [data-vinyl="drawn"]').waitFor({ timeout: 20_000 * cpuRate })
  const rendered = (await turntable.getAttribute("data-vinyl")) === "3d"
  console.log(`vinyl: the turntable draws with ${rendered ? "WebGL" : "CSS"}`)
  // Spec: the slider shows the time in 5 s steps, so the scratch starts from an exact time: from wherever playback
  // stopped, a 5.4 s scratch read 5 or 10 s depending on which side of a step it started.
  await position.focus()
  await page.keyboard.press("Home")
  const before = Number(await position.inputValue())
  const table = await turntable.boundingBox()
  const platter = rendered ? null : await turntable.locator('[data-slot="vinyl-platter"]').boundingBox()
  const recordRingOnStage = rendered
    ? {
        x: table.x + table.width * 0.4258,
        y: table.y + table.height * 0.5674,
        rx: table.width * 0.1,
        ry: table.height * 0.072,
      }
    : {
        x: platter.x + platter.width / 2,
        y: platter.y + platter.height / 2,
        rx: platter.width * 0.3,
        ry: platter.width * 0.3,
      }
  const ring = recordRingOnStage
  await page.mouse.move(ring.x, ring.y - ring.ry)
  await page.mouse.down()
  for (let step = 1; step <= 108; step++) {
    const angle = -90 + step * 10
    await page.mouse.move(
      ring.x + Math.cos((angle * Math.PI) / 180) * ring.rx,
      ring.y + Math.sin((angle * Math.PI) / 180) * ring.ry,
    )
    await nextFrame(page)
  }
  await page.mouse.up()
  const scratched = Number(await position.inputValue())
  console.log(`vinyl: three turns scratched ${String(before)} s to ${String(scratched)} s`)
  expect(
    Math.abs(scratched - before - 3 * 1.8) < 0.5,
    "Three turns clockwise on the record should move about 5.4 s forward",
  )

  const seek = await act(page, "Track 2", "seek", ["5:00"])
  expect(seek.ok && (await position.inputValue()) === "300", "An agent's seek should move to 5:00")
  const past = await act(page, "Track 2", "seek", [900])
  expect(!past.ok && past.error.message.includes("takes 0 to 400 seconds"), "A seek past the end should fail with why")

  await page.emulateMedia({ reducedMotion: "reduce" })
  await clearPaints(page)
  await play.click()
  // oxlint-disable-next-line eskais/no-fixed-wait -- rate measurement window: counts paints over 1 s of reduced-motion playback
  await page.waitForTimeout(1000)
  const reduced = await paints(page)
  await play.click()
  console.log(`vinyl: 1 s of playback with reduced motion, ${String(reduced)} paints`)
  expect(reduced <= 6, "Reduced motion should paint only when the time changes")
  console.log("vinyl-scrubber: ok")
}

const withPerformanceClient = async (page, run) => {
  const client = await page.context().newCDPSession(page)
  try {
    await client.send("Performance.enable")
    await run(client)
  } finally {
    await client.detach().catch(() => undefined)
  }
}

await withShowcaseE2E(
  async ({ e2e }) => {
    await e2e.assertFlows([
      { id: "safe-vault-loading", autoReset: false, run: ({ page, harness }) => safeVaultLoading(page, harness) },
      { id: "vinyl-loading", autoReset: false, run: ({ page, harness }) => vinylLoading(page, harness) },
      { id: "vinyl", autoReset: false, run: ({ page, harness }) => vinyl(page, harness) },
      { id: "without-webgl", profile: "noWebGL", autoReset: false, run: ({ page }) => withoutWebGL(page) },
    ])
    // Perf: run main-thread drag-budget checks with 2 lanes so each renderer thread keeps an uncontended core.
    await e2e.assertFlows([
      {
        id: "sun-arc",
        autoReset: false,
        run: ({ page, harness }) => withPerformanceClient(page, (client) => sunArc(page, harness, client)),
      },
      {
        id: "sun-arc-photo",
        autoReset: false,
        run: ({ page, harness }) => withPerformanceClient(page, (client) => sunArcPhoto(page, harness, client)),
      },
      {
        id: "mixer",
        autoReset: false,
        run: ({ page, harness }) => withPerformanceClient(page, (client) => mixer(page, harness, client)),
      },
      {
        id: "safe-dial",
        autoReset: false,
        run: ({ page, harness }) => withPerformanceClient(page, (client) => safeDial(page, harness, client)),
      },
      {
        id: "safe-vault",
        autoReset: false,
        run: ({ page, harness }) => withPerformanceClient(page, (client) => safeVault(page, harness, client)),
      },
    ])
    console.log("instruments-check: ok")
  },
  {
    lanes: 2,
    freezeFlowAnimations: false,
    profiles: {
      noWebGL: {
        initScripts: [() => delete window.WebGLRenderingContext],
      },
    },
  },
)
