// Spec: photographs the showcase's DJ booth, both records in, into the landing's posters: a wide one, and an upright one
// for narrow screens, where the booth stacks its waves and decks under the stage. Run it after `bun run build:showcase`,
// on a machine with a GPU, when the booth's look or the brand symbol on its wall changes.
import { writeFileSync } from "node:fs"

import { chromium } from "playwright"

import { serveShowcase } from "./showcase-browser.mjs"

const assets = new URL("../apps/site/src/assets/", import.meta.url)
const height = 704
const quality = 0.8
const wide = { file: "dj-booth-poster.webp", width: 1280, pixels: 1 }
const narrow = { file: "dj-booth-poster-narrow.webp", width: 308, pixels: 2 }

const step = (action, ...args) => ({ ref: "DJ booth", action, args })

async function photograph(browser, origin, { file, width, pixels }) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: pixels * 2 })
  await page.goto(`${origin}/?demo=dj-booth`)
  await page.locator('[data-slot="dj-booth-stage"][data-renderer="webgl"]').waitFor({ timeout: 40_000 })
  const act = (steps) => page.evaluate((given) => globalThis.agent.act({ steps: given }), steps)
  await page.waitForFunction(() => JSON.stringify(globalThis.agent.snapshot()).includes("Loop 02"))
  const played = await act([
    step("load", "A", "Loop 01"),
    step("load", "B", "Loop 02"),
    step("move", "A fader", 0.9),
    step("cue", "B", true),
    step("start", "A", "now", 9),
  ])
  if (!played.ok) throw new Error(played.error?.message)
  await page.evaluate(() => document.documentElement.setAttribute("data-radius", "none"))
  await page.getByRole("button", { name: "DJ's view" }).click()
  await page.addStyleTag({
    content: '[data-slot="dj-booth-chrome"], [data-slot="dj-booth-shade"] { visibility: hidden !important }',
  })
  // Spec: the camera eases to the DJ's view over its last second, and the records and lamps have to be in it.
  // oxlint-disable-next-line eskais/no-fixed-wait -- the camera's ease has no state on the page to wait for
  await page.waitForTimeout(4000)
  const frame = await page.screenshot()
  const webp = await page.evaluate(
    async ({ source, size, webpQuality }) => {
      const image = new Image()
      image.src = source
      await image.decode()
      const canvas = document.createElement("canvas")
      canvas.width = size.width
      canvas.height = size.height
      const context = canvas.getContext("2d")
      context.imageSmoothingQuality = "high"
      context.drawImage(image, 0, 0, size.width, size.height)
      return canvas.toDataURL("image/webp", webpQuality)
    },
    {
      source: `data:image/png;base64,${frame.toString("base64")}`,
      size: { width: width * pixels, height: height * pixels },
      webpQuality: quality,
    },
  )
  const bytes = Buffer.from(webp.slice(webp.indexOf(",") + 1), "base64")
  writeFileSync(new URL(file, assets), bytes)
  await page.close()
  console.log(`${file}: ${String(Math.round(bytes.length / 1024))} KB`)
}

const server = await serveShowcase()
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-gpu", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required", "--mute-audio"],
})
try {
  await photograph(browser, server.origin, wide)
  await photograph(browser, server.origin, narrow)
} finally {
  await browser.close()
  await server.close()
}
