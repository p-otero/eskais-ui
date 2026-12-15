/* oxlint-disable no-await-in-loop -- each flow steps through assertions in order */
import { setAppearance, withShowcaseE2E } from "./showcase-browser.mjs"

const failures = []
const scale = 2
const margin = 4
const cdpSessions = new WeakMap()

async function cdpFor(page) {
  let session = cdpSessions.get(page)
  if (!session) {
    session = await page.context().newCDPSession(page)
    cdpSessions.set(page, session)
  }
  return session
}

async function captureClipBase64(page, clip) {
  const [cdp, scroll] = await Promise.all([
    cdpFor(page),
    page.evaluate(() => ({ x: window.scrollX, y: window.scrollY })),
  ])
  const { data } = await cdp.send("Page.captureScreenshot", {
    format: "png",
    clip: { x: clip.x + scroll.x, y: clip.y + scroll.y, width: clip.width, height: clip.height, scale },
  })
  return data
}

function channel(value) {
  const c = value / 255
  return c <= 0.040_45 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

function luminance([r, g, b]) {
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

function ratio(a, b) {
  const [light, dark] = [luminance(a), luminance(b)].toSorted((x, y) => y - x)
  return (light + 0.05) / (dark + 0.05)
}

const controls = [
  ["outline button", (page) => page.getByRole("button", { name: "Outline", exact: true })],
  ["secondary button", (page) => page.getByRole("button", { name: "Secondary", exact: true })],
  ["secondary icon button", (page) => page.getByRole("button", { name: "Share", exact: true })],
  ["outline toggle", (page) => page.getByRole("button", { name: "Italic", exact: true })],
  ["pressed toggle", (page) => page.getByRole("button", { name: "Bold", exact: true })],
  ["segmented track", (page) => page.getByRole("radiogroup", { name: "Range", exact: true })],
  ["tab list", (page) => page.getByRole("tablist", { name: "Views", exact: true })],
]

async function settle(page) {
  await page.evaluate(async () => {
    await new Promise((done) => requestAnimationFrame(done))
    for (const element of document.querySelectorAll("*")) void getComputedStyle(element).backgroundColor
    for (const animation of document.getAnimations()) {
      if (animation instanceof CSSTransition) animation.finish()
    }
    await new Promise((done) => requestAnimationFrame(done))
  })
}

async function pixels(page, base64) {
  return page.evaluate(async (encoded) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${encoded}`)).blob())
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")
    context.drawImage(bitmap, 0, 0)
    return {
      width: bitmap.width,
      data: [...context.getImageData(0, 0, bitmap.width, bitmap.height).data],
    }
  }, base64)
}

async function edgeContrast(page, locator) {
  const box = await locator.boundingBox()
  const clip = {
    x: box.x - margin,
    y: box.y - margin,
    width: box.width + 2 * margin,
    height: box.height + 2 * margin,
  }
  const { width, data } = await pixels(page, await captureClipBase64(page, clip))
  const at = (x, y) => {
    const index = (Math.round(y) * width + Math.round(x)) * 4
    return [data[index], data[index + 1], data[index + 2]]
  }
  const start = margin * scale
  const right = start + Math.round(box.width * scale) - 1
  const bottom = start + Math.round(box.height * scale) - 1
  const gap = 2 * scale
  const band = 2 * scale
  const samples = []
  const side = ([x, y], [dx, dy]) => {
    const outside = at(x - dx * gap, y - dy * gap)
    const edge = Array.from({ length: band }, (_, step) => at(x + dx * step, y + dy * step))
    samples.push(Math.max(...edge.map((pixel) => ratio(pixel, outside))))
  }
  const cornerRadius = await locator.evaluate((element) =>
    Number.parseFloat(getComputedStyle(element).borderTopLeftRadius),
  )
  const radius = Math.min(box.height / 2, cornerRadius)
  const straight = box.width - 2 * radius
  for (const fraction of straight > 4 ? [0.2, 0.5, 0.8] : [0.5]) {
    const x = start + (radius + straight * fraction) * scale
    side([x, start], [0, 1])
    side([x, bottom], [0, -1])
  }
  const middle = start + (box.height * scale) / 2
  side([start, middle], [1, 0])
  side([right, middle], [-1, 0])
  return Math.min(...samples)
}

function alphaOf(page, selector, property) {
  return page.evaluate(
    ([target, name]) => {
      const element = document.querySelector(target)
      if (!element) return null
      const context = new OffscreenCanvas(1, 1).getContext("2d")
      context.fillStyle = getComputedStyle(element)[name]
      context.fillRect(0, 0, 1, 1)
      return context.getImageData(0, 0, 1, 1).data[3] / 255
    },
    [selector, property],
  )
}

function backdropOf(page, selector) {
  return page.evaluate((target) => getComputedStyle(document.querySelector(target)).backdropFilter, selector)
}

const secondary = '[data-slot="button"][data-variant="secondary"]'

async function opaque(page, scope, { cards }) {
  const checks = [
    ["menu fill", await alphaOf(page, '[role="menu"]', "backgroundColor"), 1],
    ["menu backdrop", await backdropOf(page, '[role="menu"]'), "none"],
    ["toast fill", await alphaOf(page, '[data-slot="toast"]', "backgroundColor"), 1],
    ["secondary button fill", await alphaOf(page, secondary, "backgroundColor"), 1],
  ]
  if (cards) {
    checks.push(
      ["card fill", await alphaOf(page, '[data-slot="card"]', "backgroundColor"), 1],
      ["card backdrop", await backdropOf(page, '[data-slot="card"]'), "none"],
    )
  }
  for (const [name, actual, expected] of checks) {
    if (actual !== expected) failures.push(`${scope}: ${name} is ${String(actual)}, expected ${String(expected)}`)
  }
}

async function inkContrast(page, scope) {
  const inks = await page.evaluate(() => {
    const nav = document.querySelector("[data-mobile-nav]")
    const texts = [...nav.querySelectorAll('[data-slot="mobile-nav-label"]')].map((node) => [node, 4.5])
    const icons = [...nav.querySelectorAll("a svg, button svg")]
      .filter((node) => node.getBoundingClientRect().width > 0)
      .map((node) => [node, 3])
    const found = [...texts, ...icons].map(([node, minimum]) => {
      const { x, y, width, height } = node.getBoundingClientRect()
      return {
        minimum,
        color: getComputedStyle(node).color,
        box: { x, y, width, height },
      }
    })
    const badges = [...nav.querySelectorAll('[data-slot="mobile-nav-badge"]')]
    for (const node of [...badges, ...[...texts, ...icons].map(([ink]) => ink)]) node.style.visibility = "hidden"
    return found
  })
  const top = await page.evaluate(() => document.querySelector("[data-mobile-nav]").getBoundingClientRect().top)
  const clip = {
    x: 0,
    y: top,
    width: page.viewportSize().width,
    height: page.viewportSize().height - top,
  }
  const base64 = await captureClipBase64(page, clip)
  await page.evaluate(() => {
    for (const node of document.querySelectorAll("[data-mobile-nav] *")) node.style.removeProperty("visibility")
  })
  const worst = await page.evaluate(
    async ({ encoded, items, offsetTop, dpr }) => {
      // oxlint-disable-next-line unicorn/consistent-function-scoping -- runs in the page, which can't see module scope
      const ch = (value) => {
        const c = value / 255
        return c <= 0.040_45 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
      }
      const lum = ([r, g, b]) => 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b)
      const contrastRatio = (a, b) => {
        const la = lum(a)
        const lb = lum(b)
        return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
      }
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${encoded}`)).blob())
      const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")
      context.drawImage(bitmap, 0, 0)
      const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height)
      const probe = new OffscreenCanvas(1, 1).getContext("2d")
      const out = { 4.5: Infinity, 3: Infinity }
      for (const { minimum, color, box } of items) {
        probe.clearRect(0, 0, 1, 1)
        probe.fillStyle = color
        probe.fillRect(0, 0, 1, 1)
        const [r, g, b, rawAlpha] = probe.getImageData(0, 0, 1, 1).data
        const alpha = rawAlpha / 255
        const y0 = Math.ceil((box.y - offsetTop) * dpr)
        const y1 = Math.floor((box.y + box.height - offsetTop) * dpr)
        const x0 = Math.ceil(box.x * dpr)
        const x1 = Math.floor((box.x + box.width) * dpr)
        for (let y = y0; y < y1; y++) {
          for (let x = x0; x < x1; x++) {
            const at = (y * bitmap.width + x) * 4
            const under = [data[at], data[at + 1], data[at + 2]]
            const ink = [
              r * alpha + under[0] * (1 - alpha),
              g * alpha + under[1] * (1 - alpha),
              b * alpha + under[2] * (1 - alpha),
            ]
            const next = contrastRatio(ink, under)
            if (next < out[minimum]) out[minimum] = next
          }
        }
      }
      return out
    },
    { encoded: base64, items: inks, offsetTop: top, dpr: scale },
  )
  console.log(`${scope}: labels ${worst[4.5].toFixed(2)}:1, icons ${worst[3].toFixed(2)}:1`)
  if (worst[4.5] < 4.5) failures.push(`${scope}: labels ${worst[4.5].toFixed(2)}:1 < 4.5`)
  if (worst[3] < 3) failures.push(`${scope}: icons ${worst[3].toFixed(2)}:1 < 3`)
}

const navSurface = '[data-slot="mobile-nav-surface"]'

async function navOpaque(page, scope) {
  const fill = await alphaOf(page, navSurface, "backgroundColor")
  const backdrop = await backdropOf(page, navSurface)
  if (fill !== 1 || backdrop !== "none") failures.push(`${scope}: the pill is ${String(fill)}, ${backdrop}`)
}

const flatSurfaces = [
  ["liquid-glass", "card", '[data-slot="card"]'],
  ["settings-page", "settings section", '[data-slot="settings-section-body"]'],
  ["settings-page", "switch thumb", '[data-slot="switch-thumb"]', { control: true }],
  ["settings-page", "input", 'input[data-slot="input"]', { control: true }],
]

function surfaceDepth(page, selector) {
  return page.evaluate((target) => {
    const element = document.querySelector(target)
    if (!element) return null
    const style = getComputedStyle(element)
    const context = new OffscreenCanvas(1, 1).getContext("2d")
    const alpha = (color) => {
      context.clearRect(0, 0, 1, 1)
      context.fillStyle = color
      context.fillRect(0, 0, 1, 1)
      return context.getImageData(0, 0, 1, 1).data[3] / 255
    }
    const shadows = style.boxShadow.match(/(?:rgba?|oklch|oklab|lab|lch|color)\([^)]*\)/g) ?? []
    return {
      shadow: shadows.every((color) => alpha(color) === 0) ? "none" : style.boxShadow,
      backdrop: style.backdropFilter,
      sheen: style.backgroundImage,
      fill: alpha(style.backgroundColor),
    }
  }, selector)
}

async function checkFlatSurface(page, harness, [demo, name, selector, { control = false } = {}]) {
  await page.setViewportSize({ width: 1100, height: 900 })
  await harness.reset({ route: `/?harness=1&demo=${demo}` })
  await page.locator(selector).first().waitFor()
  await page.mouse.move(0, 0)
  if (control && (await surfaceDepth(page, selector)).shadow === "none")
    failures.push(`${name}: no shadow before flat, so the flat pass proves nothing`)
  for (const theme of [null, "glass", "liquid"]) {
    for (const mode of ["light", "dark"]) {
      await page.evaluate(
        ([value, scheme]) => {
          const html = document.documentElement
          if (value) html.dataset.theme = value
          else html.removeAttribute("data-theme")
          html.classList.toggle("dark", scheme === "dark")
          html.classList.toggle("light", scheme === "light")
          html.setAttribute("data-color-scheme", scheme)
          html.setAttribute("data-elevation", "flat")
        },
        [theme, mode],
      )
      await settle(page)
      const scope = `${theme ?? "default"}/${mode} flat ${name}`
      const depth = await surfaceDepth(page, selector)
      if (control) {
        if (depth.shadow !== "none") failures.push(`${scope}: box-shadow ${depth.shadow}`)
        continue
      }
      const expected = {
        shadow: "none",
        backdrop: "none",
        sheen: "none",
        fill: 1,
      }
      if (JSON.stringify(depth) !== JSON.stringify(expected)) failures.push(`${scope}: ${JSON.stringify(depth)}`)
    }
  }
  await page.evaluate(() => document.documentElement.removeAttribute("data-elevation"))
  console.log(`${name}: flat in the default, glass and liquid themes, light and dark`)
}

async function checkFloatingNavCombo(page, harness, material, bg) {
  const cdp = await cdpFor(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await harness.reset({ route: `/?harness=1&demo=mobile-nav-floating&action&bg=${bg}&material=${material}` })
  await page.getByRole("navigation", { name: "Primary" }).waitFor()
  await page.evaluate(() => document.fonts.ready)
  for (const theme of [null, "glass", "liquid"]) {
    for (const mode of ["light", "dark"]) {
      await page.evaluate(
        ([name, scheme]) => {
          const html = document.documentElement
          if (name) html.dataset.theme = name
          else html.removeAttribute("data-theme")
          html.classList.toggle("dark", scheme === "dark")
          html.classList.toggle("light", scheme === "light")
          html.setAttribute("data-color-scheme", scheme)
        },
        [theme, mode],
      )
      await settle(page)
      const scope = `${theme ?? "default"}/${mode} floating nav, ${material} over ${bg}`
      await inkContrast(page, scope)
      if (material === "liquid" && bg === "photo") {
        const lens = await page.evaluate(() => ({
          count: document.querySelectorAll("#eskais-liquid-lens").length,
          nested: [...document.querySelectorAll("[data-mobile-nav] *")].filter((node) => {
            const own = getComputedStyle(node).backdropFilter
            const around = node.parentElement.closest('[data-slot="mobile-nav-surface"]')
            return own !== "none" && around !== null
          }).length,
        }))
        const backdrop = await backdropOf(page, navSurface)
        if (lens.count !== 1 || lens.nested > 0 || !backdrop.startsWith('url("#eskais-liquid-lens")'))
          failures.push(`${scope}: ${JSON.stringify(lens)}, ${backdrop}`)
        await page.evaluate(() => document.documentElement.setAttribute("data-elevation", "flat"))
        await settle(page)
        await navOpaque(page, `${scope} flat`)
        await page.evaluate(() => document.documentElement.removeAttribute("data-elevation"))
        await cdp.send("Emulation.setEmulatedMedia", {
          features: [{ name: "prefers-reduced-transparency", value: "reduce" }],
        })
        await settle(page)
        await navOpaque(page, `${scope} reduced transparency`)
        await cdp.send("Emulation.setEmulatedMedia", { features: [] })
      }
    }
  }
}

await withShowcaseE2E(
  async ({ e2e }) => {
    const liquidGlassFlows = ["glass", "liquid"].flatMap((theme) =>
      ["light", "dark"].map((mode) => ({
        id: `liquid-glass:${theme}:${mode}`,
        autoReset: false,
        async run({ page, harness }) {
          const cdp = await cdpFor(page)
          await page.setViewportSize({ width: 1100, height: 900 })
          await harness.reset({ route: "/?harness=1&demo=liquid-glass" })
          await page.locator("#root > *").first().waitFor({ state: "attached" })
          await page.evaluate(() => document.fonts.ready)
          if (!(await page.locator(secondary).count())) throw new Error(`No ${secondary} on the liquid-glass demo`)
          const scope = `${theme}/${mode}`
          await setAppearance(page, theme, mode)
          await page.mouse.move(0, 0)
          await settle(page)
          if (theme === "liquid") {
            for (const [name, locate] of controls) {
              const contrast = await edgeContrast(page, locate(page))
              console.log(`${scope} ${name}: edge ${contrast.toFixed(2)}:1`)
              if (contrast < 3) failures.push(`${scope} ${name}: edge contrast ${contrast.toFixed(2)} < 3`)
            }
          }
          await page.getByRole("button", { name: "Show toast" }).click()
          await page.locator('[data-slot="toast"]').first().waitFor()
          await page.getByRole("button", { name: "Project actions" }).click()
          await page.getByRole("menu").waitFor()
          if (theme === "liquid" && (await page.locator("#eskais-liquid-lens").count())) {
            const backdrop = await backdropOf(page, '[role="menu"]')
            if (!backdrop.startsWith('url("#eskais-liquid-lens")'))
              failures.push(`${scope}: the menu has no lens: ${backdrop}`)
          }
          await page.evaluate(() => document.documentElement.setAttribute("data-elevation", "flat"))
          await settle(page)
          await opaque(page, `${scope} flat`, { cards: true })
          await page.evaluate(() => document.documentElement.removeAttribute("data-elevation"))
          await cdp.send("Emulation.setEmulatedMedia", {
            features: [{ name: "prefers-reduced-transparency", value: "reduce" }],
          })
          await settle(page)
          await opaque(page, `${scope} reduced transparency`, { cards: true })
          await cdp.send("Emulation.setEmulatedMedia", { features: [] })
          await page.keyboard.press("Escape")
          await page.getByRole("menu").waitFor({ state: "hidden" })
          await page.evaluate(() => {
            for (const close of document.querySelectorAll('[data-slot="toast"] [aria-label="Dismiss"]')) close.click()
          })
          await page.locator('[data-slot="toast"]').first().waitFor({ state: "detached" })
          console.log(`${scope}: opaque under flat elevation and reduced transparency`)
        },
      })),
    )

    const floatingNavFlows = ["liquid", "surface"].flatMap((material) =>
      ["light", "dark", "photo", "stripes"].map((bg) => ({
        id: `floating-nav:${material}:${bg}`,
        autoReset: false,
        run: ({ page, harness }) => checkFloatingNavCombo(page, harness, material, bg),
      })),
    )

    const flatSurfaceFlows = flatSurfaces.map((entry) => ({
      id: `flat:${entry[1]}`,
      autoReset: false,
      run: ({ page, harness }) => checkFlatSurface(page, harness, entry),
    }))

    await e2e.assertFlows([...liquidGlassFlows, ...floatingNavFlows, ...flatSurfaceFlows])
  },
  {
    route: "/?harness=1&demo=liquid-glass",
    lanes: 4,
    freezeFlowAnimations: true,
  },
)

if (failures.length > 0) {
  console.error(failures.join("\n"))
  process.exitCode = 1
}
