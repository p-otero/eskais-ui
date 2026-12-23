import { withShowcaseDemo } from "./showcase-browser.mjs"

const failures = []

function check(label, ok, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${detail ? `: ${detail}` : ""}`)
  if (!ok) failures.push(label)
}

const near = (a, b, tolerance = 2) =>
  ["left", "top", "width", "height"].every((key) => Math.abs(a[key] - b[key]) <= tolerance)
const describe = (box) => (box ? `${box.left},${box.top} ${box.width}×${box.height}` : "none")

async function open(page, query = "") {
  await page.goto(`${new URL(page.url()).origin}/?demo=morph-check&${query}`)
  await page.locator("[data-slot=morph-demo]").waitFor()
  await page.evaluate(() => document.fonts.ready)
  await page.waitForFunction(() =>
    performance.getEntriesByType("resource").some((entry) => /\/morph(?:-[\w-]+)?\.[jt]s(?:\?|$)/.test(entry.name)),
  )
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
}

const card = (page, name) => page.locator("[data-slot=card]").filter({ hasText: name }).first()
const trigger = (page, name) => page.getByRole("button", { name, exact: true })

function boxOf(locator) {
  return locator.evaluate((element) => {
    const box = element.getBoundingClientRect()
    return { left: box.left, top: box.top, width: box.width, height: box.height }
  })
}

// Spec: where the dialog shows now: its box, moved by its animated transform, less its clip-path inset.
function visibleBox(page) {
  return page.evaluate(() => {
    const content = document.querySelector("[data-slot=dialog-content]")
    if (!content) return null
    const style = getComputedStyle(content)
    const box = content.getBoundingClientRect()
    const inset = /inset\(([^)]*?)(?: round [^)]*)?\)/
      .exec(style.clipPath)?.[1]
      .trim()
      .split(/\s+/)
      .map(Number.parseFloat)
    const [top, right, bottom, left] = !inset
      ? [0, 0, 0, 0]
      : [inset[0], inset[1] ?? inset[0], inset[2] ?? inset[0], inset[3] ?? inset[1] ?? inset[0]]
    return {
      left: box.left + left,
      top: box.top + top,
      width: box.width - left - right,
      height: box.height - top - bottom,
      opacity: Number(style.opacity),
      morph: content.getAnimations().some((animation) => animation.id === "morph"),
    }
  })
}

function seek(page, fraction) {
  return page.evaluate((at) => {
    for (const animation of document.getAnimations()) {
      animation.pause()
      animation.currentTime = Number(animation.effect.getTiming().duration) * at
    }
  }, fraction)
}

function finish(page) {
  return page.evaluate(async () => {
    for (const animation of document.getAnimations()) animation.finish()
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
  })
}

const sourceOpacity = (page) =>
  page.evaluate(() => Number(getComputedStyle(document.querySelector("[data-slot=morph-check-source]")).opacity))

async function settled(page) {
  await page.waitForFunction(() =>
    document.getAnimations().every((animation) => animation.playState !== "running" || animation.id === ""),
  )
  await finish(page)
}

async function openFromCode(page, query) {
  await open(page, query)
  await page.getByRole("button", { name: "Open from code" }).click()
  const opening = await visibleBox(page)
  await settled(page)
  return opening
}

async function checkFromCode(page) {
  await page.emulateMedia({ reducedMotion: "no-preference" })
  const opening = await openFromCode(page, "view=code")
  check("opened from code, it grows out of what morph names", opening?.morph === true, describe(opening))
  check("the source hides while the dialog is open", (await sourceOpacity(page)) === 0)

  await page.getByRole("button", { name: "Save" }).click()
  const closing = await visibleBox(page)
  check("closed from code, it shrinks back into the source", closing?.morph === true, describe(closing))
  await page.getByRole("dialog").waitFor({ state: "detached" })
  await settled(page)
  check("after a close from code the source is visible", (await sourceOpacity(page)) === 1)

  await openFromCode(page, "view=code")
  await page.getByRole("button", { name: "Leave the page" }).click()
  await page.getByRole("dialog").waitFor({ state: "detached" })
  await settled(page)
  check("after the dialog unmounts while open the source is visible", (await sourceOpacity(page)) === 1)

  await openFromCode(page, "view=code&refuse")
  await page.keyboard.press("Escape")
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  await settled(page)
  const refused = await visibleBox(page)
  check(
    "a close the app ignores leaves the dialog open and shown",
    refused !== null && refused.opacity === 1 && (await page.getByRole("dialog").count()) === 1,
    describe(refused),
  )
  await page.getByRole("button", { name: "Save" }).click()
  await page.getByRole("dialog").waitFor({ state: "detached" })
  await settled(page)
  check("and closing it afterwards shows the source again", (await sourceOpacity(page)) === 1)
}

async function checkGrowAndReturn(page, label) {
  const source = card(page, "Northwind")
  const from = await boxOf(source)
  await trigger(page, "Northwind").click()
  await seek(page, 0)
  const start = await visibleBox(page)
  check(
    `${label}: it starts over the card`,
    start?.morph && near(start, from),
    `${describe(start)} vs ${describe(from)}`,
  )
  await seek(page, 1)
  const rest = await visibleBox(page)
  await finish(page)
  const dialog = page.getByRole("dialog", { name: "Northwind" })
  const shown = await boxOf(dialog)
  check(`${label}: it ends as the dialog`, near(rest, shown), `${describe(rest)} vs ${describe(shown)}`)
  check(
    `${label}: focus moves into the dialog`,
    await dialog.evaluate((element) => element.contains(document.activeElement)),
  )
  check(
    `${label}: the card hides while its record is open`,
    (await source.evaluate((e) => getComputedStyle(e).opacity)) === "0",
  )
  await page.keyboard.press("Escape")
  await seek(page, 1)
  const end = await visibleBox(page)
  check(
    `${label}: Escape shrinks it back into the card`,
    end?.morph && near(end, from),
    `${describe(end)} vs ${describe(from)}`,
  )
  await finish(page)
  const left = await page
    .getByRole("dialog")
    .waitFor({ state: "detached" })
    .then(() => true)
    .catch(() => false)
  check(`${label}: the dialog leaves`, left)
  check(`${label}: the card shows again`, (await source.evaluate((e) => getComputedStyle(e).opacity)) === "1")
  check(
    `${label}: focus returns to the card's trigger`,
    await trigger(page, "Northwind").evaluate((e) => e === document.activeElement),
  )
}

async function checkInterruptions(page) {
  await open(page)
  await trigger(page, "Northwind").click()
  await seek(page, 0.4)
  const halfway = await visibleBox(page)
  await page.keyboard.press("Escape")
  await seek(page, 0)
  const turned = await visibleBox(page)
  check("closing halfway through opening turns back from where it is", near(turned, halfway, 1), describe(turned))
  await seek(page, 0.5)
  await page.evaluate(() => {
    for (const animation of document.getAnimations()) animation.play()
  })
  await trigger(page, "Northwind").click()
  await seek(page, 0)
  const reopened = await visibleBox(page)
  check(
    "opening again while it closes starts from where it is",
    reopened?.morph && reopened.width > 0,
    describe(reopened),
  )
  await finish(page)
  check("and it ends open", (await page.getByRole("dialog", { name: "Northwind" }).count()) === 1)
  await page.keyboard.press("Escape")
  await finish(page)
}

async function checkLayouts(page) {
  await open(page)
  const session = await page.context().newCDPSession(page)
  await session.send("Performance.enable")
  const count = async () =>
    (await session.send("Performance.getMetrics")).metrics.find((metric) => metric.name === "LayoutCount").value
  await trigger(page, "Northwind").click()
  await page.evaluate(async () => {
    globalThis.morphing = () =>
      document.getAnimations().some((animation) => animation.id === "morph" && animation.playState === "running")
    globalThis.morphFrames = 0
    const tick = () => {
      globalThis.morphFrames++
      if (globalThis.morphing()) requestAnimationFrame(tick)
    }
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
    requestAnimationFrame(tick)
  })
  const before = await count()
  await page.waitForFunction(() => !globalThis.morphing())
  const layouts = (await count()) - before
  const frames = await page.evaluate(() => globalThis.morphFrames)
  check(
    "the page doesn't lay out on every frame of the morph",
    frames >= 3 && layouts <= 1,
    `${String(layouts)} layouts in ${String(frames)} frames`,
  )
  await session.detach()
  await page.keyboard.press("Escape")
  await finish(page)
}

async function checkScrolledAndRemoved(page) {
  await open(page, "view=list")
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight))
  const target = page.locator("[data-slot=card]").nth(30)
  const name = (await target.locator("[data-slot=dialog-trigger]").textContent()).trim()
  await trigger(page, name).click()
  await finish(page)
  await page.evaluate(() => scrollBy(0, -120))
  const moved = await boxOf(target)
  await page.keyboard.press("Escape")
  await seek(page, 1)
  const end = await visibleBox(page)
  check(
    "closing returns to where the card is now, after a scroll",
    near(end, moved),
    `${describe(end)} vs ${describe(moved)}`,
  )
  await finish(page)

  await trigger(page, name).click()
  await finish(page)
  await page.getByRole("button", { name: "Remove" }).click()
  await page.keyboard.press("Escape")
  const removed = await visibleBox(page)
  check("with its card removed it fades out in place", removed !== null && !removed.morph, describe(removed))
  await finish(page)

  const far = page.locator("[data-slot=card]").nth(2)
  const farName = (await far.locator("[data-slot=dialog-trigger]").textContent()).trim()
  await trigger(page, farName).click()
  await finish(page)
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight))
  await page.keyboard.press("Escape")
  check("with its card scrolled off screen it fades out in place", (await visibleBox(page))?.morph === false)
  await finish(page)
}

async function checkReducedMotion(page) {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await open(page)
  await page.evaluate(() => {
    const animate = Element.prototype.animate
    globalThis.morphKeyframes = []
    Element.prototype.animate = function record(keyframes, options) {
      const animation = animate.call(this, keyframes, options)
      globalThis.morphKeyframes.push(...animation.effect.getKeyframes())
      return animation
    }
  })
  await trigger(page, "Northwind").click()
  await page.getByRole("dialog", { name: "Northwind" }).waitFor()
  const content = await visibleBox(page)
  const keyframes = await page.evaluate(() => globalThis.morphKeyframes)
  check(
    "reduced motion: nothing moves, the dialog opens in place",
    content !== null &&
      !content.morph &&
      keyframes.every((frame) => frame.transform === undefined && frame.clipPath === undefined),
    `${String(keyframes.length)} keyframes`,
  )
  await finish(page)
  await page.keyboard.press("Escape")
  await finish(page)
  await page.emulateMedia({ reducedMotion: "no-preference" })
}

async function checkKeyboardTouchAndRtl(page) {
  await open(page, "dir=rtl")
  await trigger(page, "Northwind").focus()
  await page.keyboard.press("Enter")
  await seek(page, 0)
  const clip = await page.evaluate(
    () => getComputedStyle(document.querySelector("[data-slot=dialog-content]")).clipPath,
  )
  const [, insetRight, , insetLeft] = /inset\(([^)]*?) round/.exec(clip)[1].split(/\s+/).map(Number.parseFloat)
  check("right to left: Enter opens it, anchored at the inline start (right)", insetRight === 0 && insetLeft > 0, clip)
  await finish(page)
  await page.keyboard.press("Escape")
  await finish(page)

  const box = await boxOf(card(page, "Northwind"))
  const hit = await page.evaluate(({ left, top, width, height }) => {
    const edges = [
      [left + 8, top + height / 2],
      [left + width - 8, top + height / 2],
      [left + width / 2, top + 8],
      [left + width / 2, top + height - 8],
    ]
    return edges.every(([x, y]) => document.elementFromPoint(x, y)?.closest("[data-slot=dialog-trigger]"))
  }, box)
  check("the whole card is the trigger's hit area", hit && box.height >= 44, `${String(box.height)}px tall`)
}

async function checkTwoAtOnce(page) {
  await open(page, "view=two")
  await page.evaluate(() => {
    const animate = Element.prototype.animate
    globalThis.morphsStarted = 0
    Element.prototype.animate = function record(keyframes, options) {
      if (options?.id === "morph") globalThis.morphsStarted++
      return animate.call(this, keyframes, options)
    }
  })
  await trigger(page, "Marta Ruiz").click()
  await trigger(page, "Northwind").click()
  await page.locator("[data-slot=dialog-content][data-open]").nth(1).waitFor()
  const playing = await page.evaluate(() => globalThis.morphsStarted)
  check("two dialogs morph at the same time", playing === 2, `${String(playing)} morphs`)
  await finish(page)
  check("both stay open", (await page.locator("[data-slot=dialog-content][data-open]").count()) === 2)
}

await withShowcaseDemo(async (page) => {
  await open(page)
  await checkGrowAndReturn(page, "light, 1100px")
  await page.emulateMedia({ colorScheme: "dark", forcedColors: "active" })
  await open(page)
  await checkGrowAndReturn(page, "dark, forced colours")
  await page.emulateMedia({ colorScheme: "light", forcedColors: "none" })
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page)
  await checkGrowAndReturn(page, "390px sheet")
  await page.setViewportSize({ width: 1100, height: 900 })
  await checkInterruptions(page)
  await checkLayouts(page)
  await checkScrolledAndRemoved(page)
  await checkFromCode(page)
  await checkReducedMotion(page)
  await checkKeyboardTouchAndRtl(page)
  await checkTwoAtOnce(page)
})

if (failures.length > 0) {
  console.error(`\n${String(failures.length)} morph check(s) failed`)
  process.exit(1)
}
