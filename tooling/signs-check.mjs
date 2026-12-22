import { withShowcaseE2E } from "./showcase-browser.mjs"

function expect(condition, message) {
  if (!condition) throw new Error(message)
}

const demoUrl = (origin, demo) => `${origin}/?demo=${demo}`

async function countFrames(page, milliseconds) {
  return page.evaluate(
    (duration) =>
      new Promise((done) => {
        const original = window.requestAnimationFrame
        let calls = 0
        window.requestAnimationFrame = (callback) => {
          calls++
          return original.call(window, callback)
        }
        setTimeout(() => {
          window.requestAnimationFrame = original
          done(calls)
        }, duration)
      }),
    milliseconds,
  )
}

// Spec: the sign steps a dot every 1/24 s of its own clock and paints only when a dot changes. A loaded machine gives
// a real-time window few frames, so the page runs on Playwright's clock: a second is 60 frames, whatever the CPU.
const frameMs = 1000 / 60

async function ledPaintsOver(page, milliseconds) {
  await page.evaluate(() => (window.ledProbe.paints.length = 0))
  await page.clock.runFor(milliseconds)
  return page.evaluate(() => window.ledProbe.paints.length)
}

async function settleOnClock(page, promise) {
  const settled = promise.then(() => true)
  for (;;) {
    // oxlint-disable-next-line no-await-in-loop -- each frame lets the page queue the frames the next one runs
    if (await Promise.race([settled, page.clock.runFor(frameMs).then(() => false)])) return
  }
}

async function scrollUntilTheBoardIsHidden(page) {
  await page.evaluate(
    () =>
      new Promise((done) => {
        const observer = new IntersectionObserver(([entry]) => {
          if (entry?.isIntersecting) return
          observer.disconnect()
          done()
        })
        observer.observe(document.querySelector('[data-slot="led-matrix-board"]'))
        window.scrollTo(0, document.body.scrollHeight)
      }),
  )
}

async function checkLedMatrix(browser, origin) {
  const context = await browser.newContext({ viewport: { width: 1100, height: 900 }, deviceScaleFactor: 2 })
  try {
    const page = await context.newPage()
    const errors = []
    page.on("pageerror", (error) => errors.push(error.message))
    await page.clock.install()
    await page.goto(demoUrl(origin, "led-matrix"))
    await page.waitForSelector('[data-slot="led-matrix-dots"]')
    await page.waitForFunction(() => (window.ledProbe?.paints.length ?? 0) > 0)
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000))
    const sign = page.getByRole("marquee", { name: "Pharmacy sign" })

    const scrolling = await ledPaintsOver(page, 1000)
    console.log(`Scrolling for 60 frames over 1 s: ${String(scrolling)} paints`)
    expect(
      scrolling >= 23 && scrolling <= 25,
      `A sign at 24 dots a second should paint 24 times in 60 frames, not ${String(scrolling)}`,
    )

    await sign.getByRole("button", { name: "Pause" }).click()
    await page.clock.runFor(2 * frameMs)
    const paused = await ledPaintsOver(page, 1000)
    console.log(`Paused for 1 s: ${String(paused)} paints`)
    expect(paused === 0, "A paused sign paints")

    await settleOnClock(
      page,
      page.evaluate(() => window.ledProbe.agent.act({ steps: [{ ref: "Pharmacy sign", action: "resume" }] })),
    )
    const resumed = await ledPaintsOver(page, 1000)
    expect(
      resumed >= 23 && resumed <= 25,
      `An agent's resume should start the sign again, not paint ${String(resumed)}`,
    )

    await scrollUntilTheBoardIsHidden(page)
    const offScreen = await ledPaintsOver(page, 1000)
    console.log(`Scrolled off screen for 1 s: ${String(offScreen)} paints`)
    expect(offScreen === 0, "A sign off screen paints")
    await page.evaluate(() => window.scrollTo(0, 0))

    await page.evaluate(() => {
      window.motionChanged = new Promise((done) => {
        matchMedia("(prefers-reduced-motion: reduce)").addEventListener("change", () => done(), { once: true })
      })
    })
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.evaluate(() => window.motionChanged)
    const paged = await ledPaintsOver(page, 2500)
    console.log(`Reduced motion for 2.5 s: ${String(paged)} paints`)
    expect(paged === 0, `Under reduced motion the sign should hold a page, not paint ${String(paged)} times`)
    const turned = await ledPaintsOver(page, 1000)
    expect(turned === 1, `After its 3 s the page should turn once, not ${String(turned)} times`)
    await page.emulateMedia({ reducedMotion: "no-preference" })

    const text = await sign.locator('[data-slot="led-matrix-text"]').textContent()
    expect(text?.startsWith("Pharmacy on duty"), `The live text should be the first message, not ${String(text)}`)
    expect(errors.length === 0, `The LED page threw: ${errors.join("; ")}`)
  } finally {
    await context.close()
  }
}

async function checkIdle(page, origin, demo, settleMs) {
  await page.goto(demoUrl(origin, demo))
  // oxlint-disable-next-line eskais/no-fixed-wait -- waits for the sign's scripted intro animation to finish before measuring idle rAFs
  await page.waitForTimeout(settleMs)
  const frames = await countFrames(page, 2000)
  console.log(`${demo} idle for 2 s: ${String(frames)} frame callbacks`)
  expect(frames === 0, `${demo} asks for frames while idle`)
}

async function checkNeonSign(page, origin) {
  await checkIdle(page, origin, "neon-sign", 2500)
  const studio = page.getByRole("status", { name: "Studio" })
  const result = await page.evaluate(() =>
    window.neonProbe.agent.act({ steps: [{ ref: "Studio", action: "turnOff" }] }),
  )
  expect(
    result.ok && (await studio.getAttribute("data-state")) === "off",
    "An agent's turnOff should switch the sign off",
  )
  await page.getByRole("switch", { name: "Studio live" }).click()
  expect((await studio.getAttribute("data-striking")) === "", "Turning the sign on should strike it")
  await page.waitForFunction(
    () => document.querySelector('[role="status"][aria-label="Studio"]')?.getAttribute("data-striking") === null,
    undefined,
    { timeout: 5000 },
  )
  expect((await studio.getAttribute("data-striking")) === null, "The strike should end")
}

async function checkChalkboard(page, origin) {
  await checkIdle(page, origin, "chalkboard", 7000)
  await page.getByRole("button", { name: "Wipe and rewrite" }).click()
  const board = page.getByRole("region", { name: "Today's menu" })
  expect(await board.getByRole("heading", { name: "Tonight" }).isVisible(), "The new words should be on the board")
  await board.locator('[data-slot="chalkboard-erasing"]').waitFor({ state: "detached", timeout: 5000 })
  expect((await board.locator('[data-slot="chalkboard-erasing"]').count()) === 0, "The smudge should clear")
}

async function checkTeletext(page, origin) {
  await checkIdle(page, origin, "teletext", 800)
  const region = page.locator('[data-slot="teletext-page"]')
  await region.focus()
  await page.keyboard.type("400")
  expect(
    (await page.locator('[data-slot="teletext-number"][data-searching]').count()) === 1,
    "The counter should search after three digits",
  )
  await page.waitForFunction(
    () => document.querySelector('[data-slot="teletext-page"]')?.getAttribute("aria-label") === "Weather",
    undefined,
    { timeout: 4000 },
  )
  expect((await region.getAttribute("aria-label")) === "Weather", "Typing 400 should tune to the weather")
  await page.getByRole("button", { name: "TV guide" }).click()
  await page.waitForFunction(
    () => document.querySelector('[data-slot="teletext-page"]')?.getAttribute("aria-label") === "TV guide",
    undefined,
    { timeout: 4000 },
  )
  expect((await region.getAttribute("aria-label")) === "TV guide", "The yellow key should go to the TV guide")
  const box = await page.locator('[data-slot="teletext"]').boundingBox()
  expect(Math.abs(box.width / box.height - 4 / 3) < 0.01, "The set should be 4:3")
}

async function checkTeletextOnTv(page, origin) {
  await page.goto(demoUrl(origin, "teletext-tv"))
  await page.waitForSelector('[data-slot="teletext-page"]')
  await page.waitForFunction(() => {
    const picture = document.querySelector('[data-slot="retro-tv-picture"]')
    const set = document.querySelector('[data-slot="teletext"]')
    if (!picture || !set) return false
    const screenWidth = Number.parseFloat(getComputedStyle(picture).getPropertyValue("--retro-tv-screen-width"))
    return screenWidth > 0 && Math.abs(set.offsetWidth - screenWidth) <= 1
  })
  const fit = await page.evaluate(() => {
    const picture = getComputedStyle(document.querySelector('[data-slot="retro-tv-picture"]'))
    const set = document.querySelector('[data-slot="teletext"]')
    return {
      screen: [
        Number.parseFloat(picture.getPropertyValue("--retro-tv-screen-width")),
        Number.parseFloat(picture.getPropertyValue("--retro-tv-screen-height")),
      ],
      grid: [set.offsetWidth, set.offsetHeight],
      red: getComputedStyle(document.querySelector('[data-fastext="red"]')).color,
      mosaic: getComputedStyle(document.querySelector('[data-slot="teletext-mosaic"]')).filter,
    }
  })
  console.log(`Teletext on the TV: grid ${fit.grid.join("×")} px, screen ${fit.screen.map(Math.round).join("×")} px`)
  expect(
    Math.abs(fit.grid[0] - fit.screen[0]) <= 1 && Math.abs(fit.grid[1] - fit.screen[1]) <= 1,
    "The teletext grid should fill the TV's screen",
  )
  expect(fit.red === "rgb(255, 42, 31)", `Phosphor recoloured teletext red to ${fit.red}`)
  expect(fit.mosaic === "none", `Phosphor glow reached the mosaics: ${fit.mosaic}`)
  await page.getByRole("button", { name: "Power" }).click()
  await page.waitForFunction(
    () => document.querySelector('[data-slot="retro-tv-picture"]')?.inert === true,
    undefined,
    { timeout: 4000 },
  )
  expect(
    await page.locator('[data-slot="retro-tv-picture"]').evaluate((picture) => picture.inert),
    "Switched off, the teletext should be inert",
  )
}

await withShowcaseE2E(
  async ({ e2e, origin, browser }) => {
    await e2e.assertFlows([
      { id: "led-matrix", autoReset: false, run: () => checkLedMatrix(browser, origin) },
      { id: "neon-sign", autoReset: false, run: ({ page }) => checkNeonSign(page, origin) },
      { id: "chalkboard", autoReset: false, run: ({ page }) => checkChalkboard(page, origin) },
      { id: "teletext", autoReset: false, run: ({ page }) => checkTeletext(page, origin) },
      { id: "teletext-tv", autoReset: false, run: ({ page }) => checkTeletextOnTv(page, origin) },
    ])
    console.log("signs-check: ok")
  },
  { lanes: 4, freezeFlowAnimations: false, route: "/?harness=1&demo=blank" },
)
