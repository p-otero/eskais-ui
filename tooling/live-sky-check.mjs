import { withShowcaseDemo } from "./showcase-browser.mjs"

const frameP95BudgetMs = 12
const readingTaskBudgetMs = 120

function expect(condition, message) {
  if (!condition) throw new Error(message)
}

const percentile = (values, p) => {
  const sorted = values.toSorted((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] ?? 0
}

const forecast = {
  current: {
    time: 1_795_600_800,
    interval: 900,
    temperature_2m: 11.6,
    precipitation: 0.9,
    rain: 0.9,
    showers: 0,
    snowfall: 0,
    cloud_cover: 100,
    weather_code: 63,
    wind_speed_10m: 24,
    wind_direction_10m: 240,
    is_day: 1,
    visibility: 8000,
  },
  hourly: { time: [1_795_600_800], precipitation: [3.1] },
}

const framesProvingTheLoopRuns = 20

// Spec: a slow runner draws fewer frames in a fixed window without anything being wrong, so a running sky is proven by
// the frames it goes on drawing, however long a busy machine takes to draw them.
const framesDrawn = async (page, count = framesProvingTheLoopRuns) => {
  await page.evaluate(() => (window.skyProbe.frames.length = 0))
  const drawing = await page
    .waitForFunction((least) => window.skyProbe.frames.length >= least, count, { timeout: 60_000 })
    .then(
      () => true,
      () => false,
    )
  const frames = await page.evaluate(() => [...window.skyProbe.frames])
  expect(drawing, `The sky should go on drawing while it's shown, but drew ${String(frames.length)} frames in 60 s`)
  return frames
}

// Spec: a frame already drawing when the sky pauses still reports; the count starts once two browser frames pass with none.
const framesStop = (page) =>
  page.evaluate(
    () =>
      new Promise((stopped) => {
        let seen = window.skyProbe.frames.length
        let quiet = 0
        const tick = () => {
          const now = window.skyProbe.frames.length
          quiet = now === seen ? quiet + 1 : 0
          seen = now
          if (quiet >= 2) stopped()
          else requestAnimationFrame(() => setTimeout(tick))
        }
        requestAnimationFrame(() => setTimeout(tick))
      }),
  )

const framesOver = async (page, ms) => {
  await page.evaluate(() => (window.skyProbe.frames.length = 0))
  await page.waitForTimeout(ms)
  return page.evaluate(() => [...window.skyProbe.frames])
}

const quietAfterInputMs = 250
const scrubAttempts = 5

const paintsNow = (page) =>
  page.evaluate(() => Number(document.querySelector('[data-slot="live-sky-scene"]').dataset.staticPaints))

async function paintsSettled(page) {
  for (;;) {
    // oxlint-disable-next-line no-await-in-loop -- the count is read again after each quiet spell
    const before = await paintsNow(page)
    // oxlint-disable-next-line no-await-in-loop -- a repaint the last keys started has this long to show
    await page.waitForTimeout(700)
    // oxlint-disable-next-line no-await-in-loop -- settled once a spell passes without a repaint
    if ((await paintsNow(page)) === before) return before
  }
}

// Spec: a starved page can read the paints back more than the quiet time after the last key, when the repaint that
// follows the scrub has rightly come, so the paints are read in the page as each key lands.
async function scrubbed(page, key) {
  await page.evaluate(() => {
    if (!window.keysAt) {
      addEventListener(
        "keydown",
        () =>
          window.keysAt.push({
            at: performance.now(),
            paints: Number(document.querySelector('[data-slot="live-sky-scene"]').dataset.staticPaints),
          }),
        { capture: true },
      )
    }
    window.keysAt = []
  })
  for (let press = 0; press < 8; press++) {
    // oxlint-disable-next-line no-await-in-loop -- keys land one after another, as a person scrubbing presses them
    await page.keyboard.press(key)
    // oxlint-disable-next-line no-await-in-loop -- the gap between presses is part of the scrub
    await page.waitForTimeout(40)
  }
  return page.evaluate(() => ({
    longestGap: Math.max(...window.keysAt.slice(1).map((pressed, index) => pressed.at - window.keysAt[index].at)),
    paints: window.keysAt.at(-1).paints,
  }))
}

const cebuBronzeFacade = { left: 0.17, right: 0.24, top: 0.55, bottom: 0.75 }

const darkestAndBrightestFifth = (page) =>
  page.evaluate(
    (box) =>
      new Promise((done) => {
        const canvas = document.querySelector('[data-slot="live-sky-scene"] [data-slot="live-sky-canvas"]')
        const frames = window.skyProbe.frames
        const push = frames.push.bind(frames)
        frames.push = (pushed) => {
          frames.push = push
          const copy = document.createElement("canvas")
          copy.width = canvas.width
          copy.height = canvas.height
          const context = copy.getContext("2d")
          context.drawImage(canvas, 0, 0)
          const { data } = context.getImageData(
            Math.round(box.left * canvas.width),
            Math.round(box.top * canvas.height),
            Math.round((box.right - box.left) * canvas.width),
            Math.round((box.bottom - box.top) * canvas.height),
          )
          const light = []
          for (let at = 0; at < data.length; at += 4)
            light.push(0.2126 * data[at] + 0.7152 * data[at + 1] + 0.0722 * data[at + 2])
          light.sort((a, b) => a - b)
          const fifth = Math.floor(light.length / 5)
          let dark = 0
          let bright = 0
          for (let index = 0; index < fifth; index++) {
            dark += light[index]
            bright += light[light.length - 1 - index]
          }
          done({ dark: dark / fifth, bright: bright / fifth })
          return push(pushed)
        }
      }),
    cebuBronzeFacade,
  )

const scene = (page) => page.locator('[data-slot="live-sky-scene"]').first()

// Spec: each case opens its own page, so the console error a blocked worker logs doesn't fail the showcase's own page.
async function drawsIn(page, { setup, csp } = {}) {
  const other = await page
    .context()
    .browser()
    .newPage({ viewport: { width: 1100, height: 900 } })
  try {
    await other.addInitScript(() => {
      const Native = globalThis.Worker
      globalThis.workersStarted = 0
      globalThis.Worker = class extends Native {
        constructor(...args) {
          super(...args)
          globalThis.workersStarted += 1
        }
      }
    })
    if (setup) await other.addInitScript(setup)
    if (csp) {
      await other.route(
        (url) => url.pathname === "/",
        async (route) => {
          const response = await route.fetch()
          await route.fulfill({ response, headers: { ...response.headers(), "content-security-policy": csp } })
        },
      )
    }
    await other.goto(page.url().replace(/\/(\?.*)?$/, "/?demo=live-sky&live=0&preset=downpour"))
    await other.waitForFunction(
      () => Number(document.querySelector('[data-slot="live-sky-scene"]')?.dataset.staticPaints) >= 2,
      undefined,
      { timeout: 30_000 },
    )
    const frames = await framesDrawn(other)
    return other.evaluate((count) => {
      const sky = document.querySelector('[data-slot="live-sky-scene"]')
      return {
        frames: count,
        thread: sky.dataset.thread,
        renderer: sky.dataset.renderer,
        workers: globalThis.workersStarted ?? 0,
      }
    }, frames.length)
  } finally {
    await other.close()
  }
}

const photoShown = (page) =>
  page.locator('[data-slot="live-sky-scene"][data-background="photo"]').first().waitFor({ timeout: 60_000 })

await withShowcaseDemo(
  async (page) => {
    const requests = []
    await page.route(
      (url) => url.hostname !== "localhost",
      (route) => {
        const url = new URL(route.request().url())
        requests.push(url)
        if (url.hostname.endsWith("open-meteo.com")) return route.fulfill({ json: forecast })
        return route.abort()
      },
    )
    await page.goto(page.url().replace(/\/(\?.*)?$/, "/?demo=live-sky&preset=downpour"))
    await scene(page).and(page.locator("[data-mode]")).waitFor()
    const renderer = await scene(page).getAttribute("data-renderer")
    console.log(`Renderer: ${String(renderer)}`)
    expect(renderer === "webgl-software", `SwiftShader should be detected as software GL, not ${String(renderer)}`)

    await page.waitForFunction(() => document.querySelector('[data-slot="live-sky-scene"]').dataset.staticPaints >= 3)
    await page.waitForTimeout(2500)
    const paintsBefore = await scene(page).getAttribute("data-static-paints")
    const running = await framesDrawn(page)
    const paintsAfter = await scene(page).getAttribute("data-static-paints")
    expect(
      paintsBefore === paintsAfter,
      `The street and sky were painted again while the weather held (${String(paintsBefore)} → ${String(paintsAfter)})`,
    )
    console.log(
      `Downpour on software GL: ${String(running.length)} frames drawn, p95 ${percentile(running, 95).toFixed(2)} ms`,
    )
    expect(
      percentile(running, 95) <= frameP95BudgetMs,
      `A frame's drawing p95 should stay under ${String(frameP95BudgetMs)} ms`,
    )

    const live = page.getByRole("group", { name: "A Coruña sky" })
    await live.scrollIntoViewIfNeeded()
    await live.getByText("Moderate rain", { exact: true }).waitFor()
    const forecastRequest = requests.find((url) => url.pathname.endsWith("/forecast"))
    expect(
      forecastRequest?.searchParams.get("latitude") === "43.37",
      "The forecast should be asked for the rounded latitude",
    )
    expect(
      requests.every((url) => url.hostname.endsWith("open-meteo.com")),
      "Only Open-Meteo should be asked",
    )

    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    await page.setViewportSize({ width: 1100, height: 300 })
    const staticPaints = () => scene(page).evaluate((element) => Number(element.dataset.staticPaints))
    await page.getByRole("slider", { name: "Rain" }).focus()
    // Spec: the sky repaints once input has been quiet for 250 ms, so a scrub whose keys a starved page handled further
    // apart than that is rightly repainted between them; only a scrub that reached the page as pressed is judged.
    let settledPaints = 0
    let whileScrubbing = 0
    let longestGap = Number.POSITIVE_INFINITY
    for (let attempt = 0; attempt < scrubAttempts && longestGap >= quietAfterInputMs; attempt++) {
      // oxlint-disable-next-line no-await-in-loop -- each attempt starts once the last one's repaints have settled
      settledPaints = await paintsSettled(page)
      // Spec: a scrub that went right leaves the rain at its top, so the next one goes back left.
      // oxlint-disable-next-line no-await-in-loop -- attempts run one after another
      const scrub = await scrubbed(page, attempt % 2 === 0 ? "ArrowRight" : "ArrowLeft")
      longestGap = scrub.longestGap
      whileScrubbing = scrub.paints
      if (longestGap >= quietAfterInputMs)
        console.log(`Scrubbing the rain: the page took ${longestGap.toFixed(0)} ms between two keys, so again`)
    }
    expect(
      longestGap < quietAfterInputMs,
      `The page should handle scrubbed keys less than ${String(quietAfterInputMs)} ms apart in one of ${String(scrubAttempts)} tries`,
    )
    await page
      .waitForFunction(
        (before) => Number(document.querySelector('[data-slot="live-sky-scene"]').dataset.staticPaints) > before,
        whileScrubbing,
      )
      .catch(() => {})
    await page.waitForTimeout(700)
    const afterScrubbing = await staticPaints()
    console.log(
      `Scrubbing the rain: ${String(whileScrubbing - settledPaints)} static paints while keys came, ${String(afterScrubbing - whileScrubbing)} once they stopped`,
    )
    expect(whileScrubbing === settledPaints, "Scrubbing the rain should only move the rain until the keys stop")
    expect(
      afterScrubbing === whileScrubbing + 1,
      "The sky should be painted and lit again once, after the scrubbing stops",
    )

    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    await page.locator('[data-slot="live-sky-scene"][data-mode="paused"]').first().waitFor()
    await framesStop(page)
    const hidden = await framesOver(page, 1500)
    console.log(`Off screen: ${String(hidden.length)} frames in 1.5 s`)
    expect(hidden.length === 0, "The sky draws while it's off screen")
    expect((await scene(page).getAttribute("data-mode")) === "paused", "An off-screen sky should be paused")

    await page.setViewportSize({ width: 1100, height: 900 })
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.locator('[data-slot="live-sky-scene"][data-mode="still"]').first().waitFor()
    const still = await framesOver(page, 2000)
    console.log(`Reduced motion: ${String(still.length)} frames in 2 s`)
    expect((await scene(page).getAttribute("data-mode")) === "still", "Reduced motion should show stills")
    expect(still.length <= 1, `Reduced motion should hold a still, not draw ${String(still.length)} frames`)
    const fade = await scene(page)
      .locator('[data-slot="live-sky-still"]')
      .first()
      .evaluate((canvas) => getComputedStyle(canvas).transitionDuration)
    expect(fade === "2.4s", `The stills should crossfade over 2.4 s, not ${fade}`)
    await page.emulateMedia({ reducedMotion: "no-preference" })

    const refused = await page.evaluate(() =>
      window.skyProbe.agent.act({ steps: [{ ref: "Simulated sky", action: "refresh" }] }),
    )
    expect(
      !refused.ok && refused.error.message.includes("simulated weather"),
      "A simulated sky should refuse refresh with why",
    )

    await page.addInitScript(() => {
      window.longTasks = []
      window.longFrames = []
      new PerformanceObserver((list) => window.longTasks.push(...list.getEntries())).observe({ type: "longtask" })
      new PerformanceObserver((list) => window.longFrames.push(...list.getEntries())).observe({
        type: "long-animation-frame",
      })
    })
    await page.goto(page.url().replace(/\/(\?.*)?$/, "/?demo=live-sky&live=0&background=street&preset=downpour"))
    await page.locator('[data-slot="live-sky-scene"][data-background="street"]').first().waitFor()
    const readingFrom = await page.evaluate(() => performance.now())
    await page.getByRole("radio", { name: "Photo" }).click()
    await photoShown(page)
    const { longestWhileReading, blockingFrame } = await page.evaluate((from) => {
      const frame = window.longFrames
        .filter((entry) => entry.startTime + entry.duration >= from)
        .toSorted((a, b) => b.blockingDuration - a.blockingDuration)[0]
      return {
        longestWhileReading: Math.max(
          0,
          ...window.longTasks.filter((task) => task.startTime >= from).map((task) => task.duration),
        ),
        blockingFrame: frame && [
          `the most blocking frame took ${frame.duration.toFixed(0)} ms, ${frame.blockingDuration.toFixed(0)} ms of it blocking`,
          `  task ${(frame.renderStart - frame.startTime).toFixed(0)} ms, animation callbacks ${(frame.styleAndLayoutStart - frame.renderStart).toFixed(0)} ms, style, layout and paint ${(frame.startTime + frame.duration - frame.styleAndLayoutStart).toFixed(0)} ms, ${String(frame.scripts.length)} scripts`,
          ...frame.scripts
            .toSorted((a, b) => b.duration - a.duration)
            .slice(0, 5)
            .map(
              (script) =>
                `${script.duration.toFixed(0)} ms in ${script.invoker} (${script.sourceFunctionName || "anonymous"} at ${script.sourceURL.split("/").pop()}:${String(script.sourceCharPosition)}), ${script.forcedStyleAndLayoutDuration.toFixed(0)} ms forced layout`,
            ),
        ],
      }
    }, readingFrom)
    console.log(`Reading the photo: the longest task held the page ${longestWhileReading.toFixed(0)} ms`)
    expect(
      longestWhileReading < readingTaskBudgetMs,
      [
        `Reading a photo should leave the page frames, not hold it for ${longestWhileReading.toFixed(0)} ms`,
        ...(blockingFrame ?? []),
      ].join("\n  "),
    )
    const overPhoto = await framesDrawn(page)
    console.log(`Downpour over the photo on software GL: ${String(overPhoto.length)} frames drawn`)
    const calibrated = await page.evaluate(() =>
      window.skyProbe.agent.act({ steps: [{ ref: "Simulated sky", action: "calibrate", args: [210, 72, 0.5] }] }),
    )
    expect(calibrated.ok, "An agent should calibrate the photo")
    await page.getByRole("button", { name: "Calibrate" }).click()
    await page.getByRole("slider", { name: "Heading" }).waitFor()
    expect(
      (await page.getByRole("slider", { name: "Heading" }).inputValue()) === "210",
      "The calibration's Heading slider should show the agent's heading",
    )

    await page.goto(page.url().replace(/\/(\?.*)?$/, "/?demo=live-sky&live=0&background=photo&preset=rain"))
    await photoShown(page)
    await page.getByRole("switch", { name: "Glass" }).click()
    await page.waitForTimeout(800)
    const wet = await darkestAndBrightestFifth(page)
    await page.getByRole("slider", { name: "Rain" }).focus()
    await page.waitForTimeout(400)
    const wetPaints = await staticPaints()
    await page.keyboard.press("Home")
    await page.waitForFunction(
      (before) => Number(document.querySelector('[data-slot="live-sky-scene"]').dataset.staticPaints) > before,
      wetPaints,
    )
    await page.waitForTimeout(300)
    const dry = await darkestAndBrightestFifth(page)
    const darkLift = wet.dark / dry.dark - wet.bright / dry.bright
    console.log(`Rain on the Cebu tower's bronze façade: its dark gaps lift ${darkLift.toFixed(3)} against its fins`)
    expect(
      darkLift < 0.2,
      "Rain should darken a façade above the ground evenly, not lift its dark gaps with the wet ground's sheen",
    )

    await page.setViewportSize({ width: 390, height: 844 })
    await page.waitForTimeout(300)
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )
    expect(overflow <= 0, `The page overflows by ${String(overflow)}px at 390px`)
    const photoRatio = await scene(page).evaluate((element) => element.clientHeight / element.clientWidth)
    expect(
      Math.abs(photoRatio - 0.75) < 0.02,
      `At phone width the photo should keep its 4:3 shape, not ${String(photoRatio)}`,
    )
    await page.goto(page.url().replace(/\/(\?.*)?$/, "/?demo=live-sky&live=0&preset=rain"))
    await scene(page).and(page.locator("[data-mode]")).waitFor()
    const ratio = await scene(page).evaluate((element) => element.clientHeight / element.clientWidth)
    expect(ratio > 1.1, "At phone width the street should stand taller than wide")
    const inWorker = await drawsIn(page)
    console.log(`In a worker: ${JSON.stringify(inWorker)}`)
    expect(inWorker.thread === "worker" && inWorker.workers >= 1, "The sky should draw in a worker where it can")
    const throwing = await drawsIn(page, {
      setup: () => {
        // oxlint-disable-next-line unicorn/consistent-function-scoping -- an init script is sent to the page alone, so it can't reach anything outside it
        globalThis.Worker = function Worker() {
          throw new Error("Workers are blocked here")
        }
      },
    })
    console.log(`Worker constructor throws: ${JSON.stringify(throwing)}`)
    expect(throwing.thread === "page", "A sky whose worker can't be made should draw on the page")
    const blocked = await drawsIn(page, { csp: "worker-src 'none'" })
    console.log(`CSP without worker-src: ${JSON.stringify(blocked)}`)
    expect(blocked.thread === "page", "A sky whose worker the CSP blocks should draw on the page")
    console.log("live-sky-check: ok")
  },
  {},
  { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] },
)
