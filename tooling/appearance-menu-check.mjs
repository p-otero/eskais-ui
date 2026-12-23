import { defineAppearance } from "../packages/app-sdk/src/appearance/light.ts"
import { localPreferences } from "../packages/app-sdk/src/entry/settings.ts"
import { withShowcaseE2E } from "./showcase-browser.mjs"

const failures = []

function check(label, ok, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${!ok && detail ? `: ${detail}` : ""}`)
  if (!ok) failures.push(label)
}

const html = (page) =>
  page.evaluate(() => ({
    dark: document.documentElement.classList.contains("dark"),
    scheme: document.documentElement.getAttribute("data-color-scheme"),
    theme: document.documentElement.getAttribute("data-theme"),
    density: document.documentElement.getAttribute("data-density"),
  }))

const lightness = (color) => {
  const channels =
    color
      .match(/[\d.]+/g)
      ?.slice(0, 3)
      .map(Number) ?? []
  return channels.reduce((sum, channel) => sum + channel, 0) / (channels.length || 1)
}

async function menu({ page, harness }) {
  await page.goto(`${new URL(page.url()).origin}/?demo=appearance-menu-check`)
  const button = page.getByRole("button", { name: "Appearance" })
  await button.waitFor()
  await button.click()
  const colours = page.getByRole("radiogroup", { name: "Colours" })
  await colours.waitFor()
  await colours.getByRole("radio", { name: "Dark" }).click()
  await page.waitForFunction(() => document.documentElement.classList.contains("dark"))
  await page.getByRole("radio", { name: "Compact" }).click()
  await page.waitForFunction(() => document.documentElement.getAttribute("data-density") === "compact")
  await page.getByRole("radio", { name: "Glass" }).click()
  await page.waitForFunction(() => document.documentElement.getAttribute("data-theme") === "glass")
  await harness.settleAnimations()
  const look = await html(page)
  check(
    "menu: each choice is on <html> as soon as it's made",
    look.dark && look.theme === "glass",
    JSON.stringify(look),
  )
  const surfaces = await page.evaluate(() => ({
    body: getComputedStyle(document.body).backgroundColor,
    popover: getComputedStyle(document.querySelector('[role="radiogroup"]').parentElement.parentElement)
      .backgroundColor,
  }))
  check(
    "menu: the page and the open popover turn dark",
    lightness(surfaces.body) < 80 && lightness(surfaces.popover) < 80,
    JSON.stringify(surfaces),
  )
  check(
    "menu: the dark choice is checked",
    (await colours.getByRole("radio", { name: "Dark" }).getAttribute("aria-checked")) === "true",
  )
  await page.keyboard.press("Escape")
  await button.waitFor()
  check(
    "menu: Escape closes it and gives the focus back",
    await button.evaluate((element) => element === document.activeElement),
  )
  const stored = await page.evaluate(() => localStorage.getItem("appearance-menu-check:settings.appearance-menu-check"))
  check("menu: the choices are kept", stored !== null && stored.includes('"density":"compact"'), String(stored))
}

const appearance = defineAppearance({
  id: "pre-paint",
  storage: localPreferences("pre-paint"),
  themes: ["default", "glass"],
  palettes: ["default"],
  crossTab: false,
})

// Spec: the page records <html> and the body's colour from a script at the top of <body>, which runs before the
// first paint, and from the first frame, so a look that arrives later than the parser shows as a difference.
const prePaintPage = `<!doctype html>
<html lang="en">
  <head>
    <script>${appearance.script()}</script>
    <style>
      body { background: rgb(255, 255, 255); }
      :root.dark body { background: rgb(10, 10, 10); }
      :root[data-density="compact"] body { margin: 4px; }
    </style>
  </head>
  <body>
    <script>
      window.atParse = {
        dark: document.documentElement.classList.contains("dark"),
        theme: document.documentElement.getAttribute("data-theme"),
        density: document.documentElement.getAttribute("data-density"),
        body: getComputedStyle(document.body).backgroundColor,
      }
      requestAnimationFrame(() => { window.firstFrame = getComputedStyle(document.body).backgroundColor })
    </script>
    <main>Board</main>
  </body>
</html>`

async function prePaint({ page }) {
  const origin = new URL(page.url()).origin
  const url = `${origin}/pre-paint-check.html`
  await page.route(url, (route) => route.fulfill({ contentType: "text/html", body: prePaintPage }))
  await page.evaluate(() =>
    localStorage.setItem(
      "pre-paint:settings.pre-paint",
      JSON.stringify({ colorScheme: "dark", theme: "glass", density: "compact" }),
    ),
  )
  await page.goto(url)
  await page.waitForFunction(() => "firstFrame" in window)
  const seen = await page.evaluate(() => ({ atParse: window.atParse, firstFrame: window.firstFrame }))
  check(
    "pre-paint: the stored look is on <html> before <body> parses",
    seen.atParse.dark && seen.atParse.theme === "glass" && seen.atParse.density === "compact",
    JSON.stringify(seen.atParse),
  )
  check(
    "pre-paint: the first frame paints the dark background",
    seen.atParse.body === "rgb(10, 10, 10)" && seen.firstFrame === "rgb(10, 10, 10)",
    JSON.stringify(seen),
  )
  await page.evaluate(() => localStorage.setItem("pre-paint:settings.pre-paint", "{broken"))
  await page.reload()
  await page.waitForFunction(() => "firstFrame" in window)
  const broken = await page.evaluate(() => window.atParse)
  check(
    "pre-paint: a record that doesn't read leaves the defaults",
    !broken.dark && broken.theme === null,
    JSON.stringify(broken),
  )
  await page.unroute(url)
}

await withShowcaseE2E(
  async ({ e2e }) => {
    await e2e.assertFlows([
      { id: "menu", run: menu },
      { id: "pre-paint", run: prePaint },
    ])
  },
  { route: "/?demo=blank", requireHarness: false, freezeFlowAnimations: false, lanes: 2 },
)

if (failures.length > 0) {
  console.error(`\n${String(failures.length)} failed`)
  process.exit(1)
}
