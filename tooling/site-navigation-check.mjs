import { chromium } from "playwright"

import { createE2E, playwrightTabOpener } from "../packages/app-sdk/src/testing/index.ts"
import { serve } from "./site-browser.mjs"

// Spec: waits for a load scale with the CPU slowdown CHECK_CPU_THROTTLE applies, as the page's default timeout does.
const cpuRate = Math.max(1, Number(process.env.CHECK_CPU_THROTTLE ?? 1))

function expect(condition, message) {
  if (!condition) throw new Error(message)
}

const hydrated = (page) =>
  page.waitForFunction(() => !document.querySelector("[data-prerendered], [data-site-pending]"))

const watch = (page) =>
  page.evaluate(() => {
    const seen = { spinner: 0, staleToc: [] }
    // oxlint-disable-next-line unicorn/consistent-function-scoping -- page.evaluate sends this function alone, so its helpers live in it
    const visible = (element) => element.getClientRects().length > 0
    // oxlint-disable-next-line unicorn/consistent-function-scoping -- page.evaluate sends this function alone, so its helpers live in it
    const tocLinks = () => [...document.querySelectorAll("nav[aria-label='On this page'] a[href*='#']")]
    const tick = () => {
      if ([...document.querySelectorAll("[data-site-pending]")].some(visible)) seen.spinner += 1
      const article = document.querySelector("[data-docs-article]")
      const headings = article
        ? [...article.querySelectorAll("[data-toc]")].filter(visible).map((heading) => heading.id)
        : []
      const listed = tocLinks().map((link) => decodeURIComponent(link.hash.slice(1)))
      const stale = listed.filter((id) => !headings.includes(id))
      if (stale.length > 0)
        seen.staleToc.push(`${document.querySelector("h1")?.textContent}: ${stale.length}/${listed.length}`)
      seen.frame = requestAnimationFrame(tick)
    }
    tick()
    window.navigationWatch = seen
  })

const watched = (page) =>
  page.evaluate(() => {
    const seen = window.navigationWatch
    cancelAnimationFrame(seen.frame)
    return { spinner: seen.spinner, staleToc: seen.staleToc }
  })

async function moveBetweenPages({ page, harness, profile }) {
  const label = profile ?? "desktop"
  await hydrated(page)
  await harness.settleAnimations()
  const held = []
  let released = false
  let requested
  const firstRequest = new Promise((resolve) => (requested = resolve))
  await page.route("**/*.js", (route) => {
    if (released) return route.continue()
    held.push(route)
    requested()
    return undefined
  })
  await watch(page)
  await page.locator("[data-docs-article] a[href='/docs/theming/']").first().click()
  await firstRequest
  await harness.nextFrame(2)
  expect(
    await page.getByRole("heading", { level: 1, name: "Installation" }).isVisible(),
    `${label}: the page that's leaving stays on screen while the next one loads`,
  )
  expect(
    !(await page.getByRole("heading", { level: 1, name: "Theming" }).isVisible()),
    `${label}: the next page isn't on screen before its code arrives`,
  )
  released = true
  await Promise.all(held.map((route) => route.continue()))
  await page.getByRole("heading", { level: 1, name: "Theming" }).waitFor()
  await harness.nextFrame(2)
  const seen = await watched(page)
  expect(seen.spinner === 0, `${label}: a "Loading page" spinner showed in ${String(seen.spinner)} frames`)
  expect(
    seen.staleToc.length === 0,
    `${label}: "On this page" listed headings not on screen in ${String(seen.staleToc.length)} frames: ${seen.staleToc.join(" | ")}`,
  )
  expect((await page.evaluate(() => window.scrollY)) === 0, `${label}: the next page opens at its top`)
}

const site = await serve()
const browser = await chromium.launch({ channel: "chrome" })
const e2e = createE2E({
  openTab: playwrightTabOpener(browser, {
    origin: site.origin,
    route: "/docs/installation/",
    viewport: { width: 1100, height: 900 },
    timeoutMs: 15_000 * cpuRate,
    profiles: {
      phone: {
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
        contextOptions: { hasTouch: true, isMobile: true },
      },
    },
  }),
  lanes: 2,
  requireHarness: false,
})

try {
  await e2e.assertFlows([
    { id: "docs-navigation-desktop", run: moveBetweenPages },
    { id: "docs-navigation-phone", profile: "phone", run: moveBetweenPages },
  ])
  console.log("site navigation: the last page stays until the next is ready, at 1100px and 390px")
} finally {
  await e2e.close().catch(() => undefined)
  await browser.close()
  await site.close()
}
