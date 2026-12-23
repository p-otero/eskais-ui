import { withShowcaseDemo } from "./showcase-browser.mjs"

const failures = []
const cpuRate = Math.max(1, Number(process.env.CHECK_CPU_THROTTLE ?? 1))

function check(label, ok, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${detail ? `: ${detail}` : ""}`)
  if (!ok) failures.push(label)
}

async function open(page, query) {
  await page.goto(`${new URL(page.url()).origin}/?demo=skeleton-of-check&${query}`)
  await page.locator("[data-slot=skeleton-of]").first().waitFor()
  await page.waitForFunction(
    () => [...document.querySelectorAll("[data-slot=skeleton-of-bones]")].every((layer) => layer.childElementCount > 0),
    undefined,
    { timeout: 5000 * cpuRate },
  )
}

// Spec: what painted, read after the frame: a task queued from requestAnimationFrame runs once the frame is drawn.
const afterPaint = () => new Promise((done) => requestAnimationFrame(() => setTimeout(done)))

function readCard(page, cardIndex) {
  return page.evaluate((index) => {
    const root = document.querySelectorAll("[data-slot=skeleton-of]")[index]
    const layer = root.querySelector("[data-slot=skeleton-of-bones]")
    const origin = layer.getBoundingClientRect()
    const card = root.querySelector("[data-slot=skeleton-of-outline] > [data-slot=card]").getBoundingClientRect()
    const bones = [...layer.children].map((bone) => {
      const box = bone.getBoundingClientRect()
      const style = getComputedStyle(bone)
      return {
        kind: bone.dataset.kind,
        x: box.left - origin.left,
        y: box.top - origin.top,
        width: box.width,
        height: box.height,
        radius: style.borderTopLeftRadius,
        fill: style.backgroundColor,
      }
    })
    return {
      card: { x: card.left - origin.left, width: card.width },
      bones,
      animation: getComputedStyle(layer).animationName,
      focusable: root.querySelectorAll("button, input, [tabindex]").length,
      inert: root.querySelector("[data-slot=skeleton-of-outline]").inert,
      sampleHidden: getComputedStyle(root.querySelector("[data-slot=skeleton-of-sample]")).display === "none",
      status: [...root.querySelectorAll("output")].map((output) => output.textContent),
    }
  }, cardIndex)
}

async function checkOutline(page, width) {
  await page.setViewportSize({ width, height: 900 })
  await open(page, "delay=600000")
  await page.getByRole("button", { name: "Detailed card" }).click()
  await page.evaluate(afterPaint)
  const { card, bones, focusable, inert, sampleHidden, status } = await readCard(page, 0)
  const lines = bones.filter((bone) => bone.kind === "line")
  const shapes = bones.filter((bone) => bone.kind === "shape")
  const avatar = shapes.find((bone) => Math.abs(bone.width - bone.height) < 1)
  const badge = shapes.find((bone) => bone.width > bone.height * 1.5)
  check("the avatar keeps its circle", avatar && Number.parseFloat(avatar.radius) >= avatar.width / 2 - 1)
  check("the badge keeps its pill", badge && Number.parseFloat(badge.radius) >= badge.height / 2 - 1)
  const paragraphLines = await page.evaluate(() => {
    const paragraph = [...document.querySelectorAll("[data-slot=skeleton-of-outline] p")].at(0)
    const range = document.createRange()
    range.selectNodeContents(paragraph)
    return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size
  })
  const paragraphBones = lines.filter((line) => line.y > (avatar?.y ?? 0) + (avatar?.height ?? 0)).length - 1
  check(
    `text is drawn line by line at ${String(width)}px`,
    paragraphBones === paragraphLines,
    `${paragraphBones} bones, ${paragraphLines} lines`,
  )
  check(
    "every bone sits inside the card",
    bones.every((bone) => bone.x >= card.x && bone.x + bone.width <= card.x + card.width + 0.5),
  )
  check("the sample renders hidden and its copy is inert", sampleHidden && inert)
  check("no control of the sample can take focus", focusable === 0, `${focusable} focusable`)
  check("the region says it's loading once", status.length === 1 && status[0] === "Loading order", status.join(", "))
  await page.keyboard.press("Tab")
  const focused = await page.evaluate(() => document.activeElement?.closest("[data-slot=skeleton-of]") !== null)
  check("Tab never lands in the outline", !focused)
}

async function checkFollows(page) {
  await open(page, "delay=600000")
  const wide = await readCard(page, 0)
  await page.setViewportSize({ width: 390, height: 900 })
  await page.evaluate(afterPaint)
  const narrow = await readCard(page, 0)
  check(
    "the outline follows the width",
    narrow.card.width < wide.card.width && narrow.bones.every((bone) => bone.x + bone.width <= narrow.card.width + 1),
  )
  await page.setViewportSize({ width: 1100, height: 900 })
  await open(page, "delay=600000&dir=rtl")
  const rtl = await readCard(page, 0)
  const avatar = rtl.bones.find((bone) => bone.kind === "shape" && Math.abs(bone.width - bone.height) < 1)
  check("right to left mirrors the outline", avatar && avatar.x > rtl.card.x + rtl.card.width / 2)
  const light = wide.bones[0].fill
  await page.evaluate(() => document.documentElement.classList.add("dark"))
  await page.evaluate(afterPaint)
  check("dark mode recolours the bones", (await readCard(page, 0)).bones[0].fill !== light)
  const dark = (await readCard(page, 0)).bones[0].fill
  await page.emulateMedia({ reducedMotion: "reduce", forcedColors: "active" })
  await page.evaluate(afterPaint)
  const calm = await readCard(page, 0)
  check("reduced motion stops the pulse", calm.animation === "none", calm.animation)
  check(
    "forced colours paint the bones in a system colour",
    calm.bones[0].fill !== dark && !calm.bones[0].fill.includes("/"),
    calm.bones[0].fill,
  )
  await page.emulateMedia({ reducedMotion: null, forcedColors: null })
}

async function checkArrival(page) {
  await open(page, "count=8")
  const shift = (label) =>
    page.evaluate(async (step) => {
      const start = performance.now()
      let total = 0
      const observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) if (entry.startTime >= start) total += entry.value
      })
      observer.observe({ type: "layout-shift", buffered: true })
      ;[...document.querySelectorAll("button")].find((button) => button.textContent === step).click()
      const settled = () =>
        step === "Arrive"
          ? !document.querySelector("[data-slot=skeleton-of-outline]") && window.skeletonOfEffects?.length === 8
          : [...document.querySelectorAll("[data-slot=skeleton-of-bones]")].every((layer) => layer.childElementCount)
      for (let frames = 0; frames < 2; frames += settled() ? 1 : 0) {
        // oxlint-disable-next-line no-await-in-loop -- a frame at a time until the change has painted twice
        await new Promise((done) => requestAnimationFrame(() => setTimeout(done)))
      }
      observer.disconnect()
      return total
    }, label)
  const arrive = await shift("Arrive")
  check("no layout shift when the content arrives", arrive === 0, `CLS ${String(arrive)}`)
  const load = await shift("Load")
  check("no layout shift when it loads again", load === 0, `CLS ${String(load)}`)
  const ran = await page.evaluate(() => window.skeletonOfEffects ?? [])
  check("the sample's effects never ran", !ran.includes("0000") && ran.length === 8, ran.join(" "))
}

// Spec: the shift of what lies below the cards, summed from a moment on; a click excludes nothing here.
function shiftsSince(page, start) {
  return page.evaluate(
    (since) =>
      new Promise((done) => {
        let total = 0
        new PerformanceObserver((list, observer) => {
          for (const entry of list.getEntries()) if (entry.startTime >= since) total += entry.value
          observer.disconnect()
          done(total)
        }).observe({ type: "layout-shift", buffered: true })
        requestAnimationFrame(() => setTimeout(() => done(total)))
      }),
    start,
  )
}

// Spec: the card's height follows the machine's fonts, so the reserve is read from the loaded cards.
async function loadedHeight(page) {
  await open(page, "count=12")
  await page.getByRole("button", { name: "Arrive" }).click()
  await page.waitForFunction(() => !document.querySelector("[data-slot=skeleton-of-outline]"))
  return page.evaluate(() =>
    Math.ceil(
      Math.max(
        ...[...document.querySelectorAll("[data-slot=skeleton-of]")].map((card) => card.getBoundingClientRect().height),
      ),
    ),
  )
}

async function checkMounts(page) {
  const reserve = await loadedHeight(page)
  await page.goto(`${new URL(page.url()).origin}/?demo=skeleton-of-check&count=12&reserve=${reserve}`)
  await page.waitForFunction(() =>
    [...document.querySelectorAll("[data-slot=skeleton-of-bones]")].every((layer) => layer.childElementCount > 0),
  )
  const reserved = await shiftsSince(page, 0)
  check(
    "a min-h of the card's height keeps the first mount from moving what is below",
    reserved === 0,
    `CLS ${reserved}, reserving ${reserve}px`,
  )
  await open(page, "count=12")
  const start = await page.evaluate(() => performance.now())
  const drawn = await page.evaluate(async () => {
    ;[...document.querySelectorAll("button")].find((button) => button.textContent === "Open again").click()
    await new Promise((done) => requestAnimationFrame(() => setTimeout(done)))
    return [...document.querySelectorAll("[data-slot=skeleton-of-bones]")].filter((layer) => layer.childElementCount)
      .length
  })
  check("a later mount draws its outline in the first frame", drawn === 12, `${drawn} of 12`)
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  const later = await shiftsSince(page, start)
  check("and moves nothing below it", later === 0, `CLS ${later}`)
}

async function checkFifty(page) {
  await open(page, "count=50")
  const cdp = await page.context().newCDPSession(page)
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: Math.max(4, cpuRate) })
  await cdp.send("Performance.enable")
  await page.getByRole("button", { name: "Arrive" }).click()
  await page.evaluate(afterPaint)
  const metric = async (name) => (await cdp.send("Performance.getMetrics")).metrics.find((m) => m.name === name).value
  const layouts = await metric("LayoutCount")
  const painted = await page.evaluate(async () => {
    ;[...document.querySelectorAll("button")].find((button) => button.textContent === "Load").click()
    await new Promise((done) => requestAnimationFrame(() => setTimeout(done)))
    const layers = [...document.querySelectorAll("[data-slot=skeleton-of-bones]")]
    return {
      drawn: layers.filter((layer) => layer.childElementCount > 0).length,
      same: new Set(layers.map((layer) => layer.innerHTML)).size,
    }
  })
  const layoutsAfter = await metric("LayoutCount")
  check("50 cards show their outline in the first frame at 4× CPU", painted.drawn === 50, `${painted.drawn} of 50`)
  check("one outline is measured and repeated", painted.same === 1, `${painted.same} different`)
  check(
    "measuring 50 outlines lays out the page at most twice",
    layoutsAfter - layouts <= 2,
    `${layoutsAfter - layouts}`,
  )
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpuRate })
}

await withShowcaseDemo(async (page) => {
  await checkOutline(page, 390)
  await checkOutline(page, 1100)
  await checkFollows(page)
  await checkArrival(page)
  await checkMounts(page)
  await checkFifty(page)
})

if (failures.length > 0) {
  console.error(`\n${failures.length} skeleton-of check(s) failed`)
  process.exit(1)
}
