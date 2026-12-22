/* oxlint-disable no-await-in-loop -- each width, mode and stage is measured in turn on one page */
import { mkdirSync } from "node:fs"
import { join, resolve } from "node:path"

import { rendered, withShowcaseE2E } from "./showcase-browser.mjs"

const failures = []
const shotsArg = process.argv.find((arg) => arg.startsWith("--screenshots="))
const shots = shotsArg ? resolve(shotsArg.slice("--screenshots=".length)) : undefined
if (shots) mkdirSync(shots, { recursive: true })

function check(label, ok, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${detail ? `: ${detail}` : ""}`)
  if (!ok) failures.push(label)
}

const cpuRate = Math.max(1, Number(process.env.CHECK_CPU_THROTTLE ?? 1))
const threeChunk = /model-viewer-(scene|rig)|model-scan-(intro|cloud)|\.glb$/

const countDraws = () => {
  globalThis.reactCommits = 0
  let renderers = 0
  // oxlint-disable-next-line no-underscore-dangle -- the name React looks for
  globalThis.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    renderers: new Map(),
    supportsFiber: true,
    isDisabled: false,
    inject(renderer) {
      renderers += 1
      this.renderers.set(renderers, renderer)
      return renderers
    },
    onCommitFiberRoot() {
      globalThis.reactCommits += 1
    },
    onCommitFiberUnmount() {},
    onPostCommitFiberRoot() {},
    checkDCE() {},
  }
  globalThis.modelDraws = { all: 0, points: 0 }
  for (const proto of [WebGLRenderingContext.prototype, WebGL2RenderingContext.prototype]) {
    for (const name of ["drawArrays", "drawElements", "drawArraysInstanced", "drawElementsInstanced"]) {
      const original = proto[name]
      if (!original) continue
      proto[name] = function draw(mode, ...rest) {
        globalThis.modelDraws.all += 1
        if (mode === 0) globalThis.modelDraws.points += 1
        return original.call(this, mode, ...rest)
      }
    }
  }
}

const draws = (page) => page.evaluate(() => ({ ...globalThis.modelDraws }))
// Spec: a moving scene draws once per browser frame, and a loaded CI box may give it few frames in a wall-clock window:
// "keeps drawing" counts draws over a number of frames, so a slow frame rate can't pass for a stopped loop.
const drawsOverFrames = (page, frames) =>
  page.evaluate(
    (count) =>
      new Promise((done) => {
        const start = globalThis.modelDraws.all
        let left = count
        const tick = () => {
          left -= 1
          if (left === 0) done(globalThis.modelDraws.all - start)
          else requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
      }),
    frames,
  )

async function drawsDuring(page, ms) {
  const before = await draws(page)
  // oxlint-disable-next-line eskais/no-fixed-wait -- observation window: asserts 0 WebGL draws over a real-time idle spell
  await page.waitForTimeout(ms)
  const after = await draws(page)
  return { all: after.all - before.all, points: after.points - before.points }
}

// Spec: the canvas draws on demand, once per browser frame while something moves, so a frame that passes without a
// draw means its loop has stopped. CI renders in software, where frames can come seconds apart: count frames, not time.
// A canvas that never stops is left to the next measurement to report.
const untilStill = (page) =>
  page.evaluate(
    (limit) =>
      new Promise((still) => {
        const deadline = performance.now() + limit
        let seen = globalThis.modelDraws.all
        let quiet = 0
        const tick = () => {
          const now = globalThis.modelDraws.all
          quiet = now === seen ? quiet + 1 : 0
          seen = now
          if (quiet >= 2 || performance.now() > deadline) still()
          else requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
      }),
    30_000 * cpuRate,
  )

function trackRequests(page) {
  const urls = []
  const listener = (request) => urls.push(request.url())
  page.on("request", listener)
  return { urls, stop: () => page.off("request", listener) }
}

async function open(page, { width, mode = "light", query = "", reducedMotion = "no-preference" }) {
  await page.setViewportSize({ width, height: 1000 })
  await page.emulateMedia({ reducedMotion })
  await page.goto(`${new URL(page.url()).origin}/?demo=model-check${query}`)
  await page.evaluate((dark) => document.documentElement.classList.toggle("dark", dark), mode === "dark")
}

const viewer = (page) => page.getByTestId("viewer").locator("[data-slot=model-viewer]")
const scanRoot = (page) => page.getByTestId("scan").locator("[data-slot=model-scan]")

async function viewerReady(page, harness) {
  await viewer(page)
    .and(page.locator("[data-status=ready]"))
    .waitFor({ timeout: 45_000 * cpuRate })
  await harness.nextFrame(2)
}

async function overflow(page) {
  return page.evaluate(() => {
    const viewport = document.documentElement.clientWidth
    const wide = document.documentElement.scrollWidth > viewport
    const parts = [...document.querySelectorAll("[data-slot=model-viewer], [data-slot=model-scan]")].filter((root) => {
      const rect = root.getBoundingClientRect()
      return root.scrollWidth > root.clientWidth + 1 || rect.right > viewport + 0.5 || rect.left < -0.5
    })
    return { page: wide, parts: parts.map((part) => part.getAttribute("aria-label")) }
  })
}

async function runScan(page, { capture } = {}) {
  await scanRoot(page).evaluate((root) => {
    globalThis.scanStages = []
    new MutationObserver(() => globalThis.scanStages.push(root.getAttribute("data-stage"))).observe(root, {
      attributes: true,
      attributeFilter: ["data-stage"],
    })
  })
  await page.getByRole("button", { name: "Make 3D" }).click()
  if (capture) {
    let previous = null
    for (;;) {
      const stage = await scanRoot(page).getAttribute("data-stage")
      if (stage !== previous) {
        previous = stage
        await capture(stage)
      }
      if (stage === "ready" || stage === "error") break
      await page.waitForFunction(
        (current) =>
          document.querySelector("[data-testid=scan] [data-slot=model-scan]")?.getAttribute("data-stage") !== current,
        stage,
        { timeout: 30_000 * cpuRate },
      )
    }
  } else {
    await scanRoot(page)
      .and(page.locator("[data-stage=ready], [data-stage=error]"))
      .waitFor({ timeout: 60_000 * cpuRate })
  }
  const recorded = await page.evaluate(() => globalThis.scanStages)
  return recorded.filter((stage, index) => stage !== recorded[index - 1])
}

const probe = (page, target) =>
  page.evaluate((name) => {
    const rig = globalThis.modelProbes?.viewer
    if (!rig) return null
    const body = rig.scene.getObjectByName("body")
    const at = body.morphTargetDictionary[name]
    const clip = rig.clipState()
    return {
      weight: rig.weight(name) ?? null,
      influence: body.morphTargetInfluences[at],
      scale: body.userData.targetScales[at],
      clip: clip.name,
      time: clip.time,
    }
  }, target)

async function pointPlacement(page) {
  return page.evaluate(() => {
    const img = document.querySelector("[data-testid=scan] [data-slot=model-scan-photo] img")
    const frame = img.getBoundingClientRect()
    const ratio = img.naturalWidth / img.naturalHeight
    const cover = getComputedStyle(img).objectFit === "cover"
    const wider = frame.width / frame.height > ratio
    const width = wider === !cover ? frame.height * ratio : frame.width
    const height = wider === !cover ? frame.height : frame.width / ratio
    const left = frame.left + (frame.width - width) / 2
    const top = frame.top + (frame.height - height) / 2
    const svg = document.querySelector("[data-testid=scan] [data-slot=model-scan-points] svg")
    const box = svg.viewBox.baseVal
    let worst = 0
    const groups = {}
    for (const group of svg.querySelectorAll("[data-source]")) {
      const dots = group.querySelectorAll("circle")
      groups[group.dataset.source] = {
        drawn: dots.length,
        count: Number(group.dataset.count),
        lines: group.querySelectorAll("line").length,
      }
      for (const dot of dots) {
        const rect = dot.getBoundingClientRect()
        const x = left + (Number(dot.getAttribute("cx")) / box.width) * width
        const y = top + (Number(dot.getAttribute("cy")) / box.height) * height
        worst = Math.max(worst, Math.hypot(rect.left + rect.width / 2 - x, rect.top + rect.height / 2 - y))
      }
    }
    return { worst, groups, cover }
  })
}

const auditControls = (page) =>
  page.evaluate(async () => {
    const colours = new Set(["color", "background-color", "all"])
    const settling = () =>
      document
        .querySelector("[data-testid=scan] [data-slot=model-scan-controls]")
        .getAnimations({ subtree: true })
        .filter((animation) => animation instanceof CSSTransition && colours.has(animation.transitionProperty))
    for (let pending = settling(); pending.length > 0; pending = settling())
      await Promise.allSettled(pending.map((animation) => animation.finished))
    const canvas = document.createElement("canvas")
    canvas.width = 1
    canvas.height = 1
    const context = canvas.getContext("2d", { willReadFrequently: true })
    const rgba = (value) => {
      context.clearRect(0, 0, 1, 1)
      context.fillStyle = "#000"
      context.fillStyle = value
      context.fillRect(0, 0, 1, 1)
      const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data
      return [r / 255, g / 255, b / 255, a / 255]
    }
    // oxlint-disable-next-line unicorn/consistent-function-scoping -- runs in the page, which sees only this function
    const luminance = ([r, g, b]) => {
      // oxlint-disable-next-line unicorn/consistent-function-scoping -- runs in the page, which sees only this function
      const c = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
      return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b)
    }
    // oxlint-disable-next-line unicorn/consistent-function-scoping -- runs in the page, which sees only this function
    const over = (top, under) => top.slice(0, 3).map((v, i) => v * top[3] + under[i] * (1 - top[3]))
    const contrast = (a, b) => {
      const [hi, lo] = [luminance(a), luminance(b)].toSorted((x, y) => y - x)
      return (hi + 0.05) / (lo + 0.05)
    }
    const root = document.querySelector("[data-testid=scan] [data-slot=model-scan-controls]")
    const controls = [...root.querySelectorAll('button, [role="radio"]')]
      .filter((element) => element.getClientRects().length > 0)
      .map((element) => {
        const box = element.getBoundingClientRect()
        const before = getComputedStyle(element, "::before")
        const bw = before.content === "none" ? 0 : Number.parseFloat(before.width) || 0
        const bh = before.content === "none" ? 0 : Number.parseFloat(before.height) || 0
        return {
          label: element.getAttribute("aria-label") ?? element.textContent.trim(),
          iconOnly: element.textContent.trim() === "",
          hit: [Math.round(Math.max(box.width, bw)), Math.round(Math.max(box.height, bh))],
        }
      })
    const texts = []
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    while (walker.nextNode()) {
      const node = walker.currentNode
      const element = node.parentElement
      if (!node.textContent.trim() || !element?.getClientRects().length) continue
      const checked = element.closest('[role="radio"][aria-checked="true"]')
      let fill = checked?.closest('[role="radiogroup"]')?.querySelector('[data-slot$="indicator"]') ?? element
      while (fill && fill !== root && rgba(getComputedStyle(fill).backgroundColor)[3] === 0) fill = fill.parentElement
      const background = rgba(getComputedStyle(fill ?? root).backgroundColor)
      const color = rgba(getComputedStyle(element).color)
      const worst = Math.min(
        ...[
          [1, 1, 1],
          [0, 0, 0],
        ].map((photo) => {
          const behind = over(background, photo)
          return contrast(over(color, behind), behind)
        }),
      )
      texts.push({ text: node.textContent.trim().slice(0, 40), worst: Math.round(worst * 100) / 100 })
    }
    return { controls, texts }
  })

// Spec: the page opens with `hold=detecting`, so the replay stops before the model arrives and the check judges the
// detecting stage with every landmark and mask in, once the points have drawn in.
async function detectBoth(page) {
  await page.getByRole("button", { name: "Make 3D" }).click()
  await page.waitForFunction(
    () => JSON.parse(document.querySelector("[data-testid=scan]")?.dataset.replay ?? "{}").held === true,
    undefined,
    { timeout: 30_000 * cpuRate },
  )
  await page.evaluate(async () => {
    const layer = document.querySelector("[data-testid=scan] [data-slot=model-scan-points]")
    for (let pending = layer.getAnimations({ subtree: true }); pending.length > 0;) {
      await Promise.allSettled(pending.map((animation) => animation.finished))
      pending = layer.getAnimations({ subtree: true })
    }
  })
}

const scanCamera = (page) => page.getByTestId("scan").locator("canvas").getAttribute("data-camera")
const scanData = (page) =>
  page
    .getByTestId("scan")
    .locator("canvas")
    .evaluate((canvas) => ({ ...canvas.dataset }))
const toolbar = (page) => page.getByTestId("scan").getByRole("toolbar", { name: "3D model controls" })

async function untilReady(page, label, errors = [], timeout = 60_000) {
  try {
    await toolbar(page).waitFor({ timeout })
  } catch (error) {
    const dump = await page.evaluate(() => {
      const section = document.querySelector("[data-testid=scan]")
      const root = section?.querySelector("[data-slot=model-scan]")
      return {
        stage: root?.dataset.stage,
        intro: root?.dataset.intro ?? null,
        handedOff: Boolean(section?.querySelector("[data-handed-off]")),
        viewer: section?.querySelector("[data-slot=model-viewer]")?.dataset.status,
        canvas: { ...section?.querySelector("canvas")?.dataset },
        replay: section?.dataset.replay,
        visibility: document.visibilityState,
      }
    })
    throw new Error(`${label}: the scan never reached its toolbar: ${JSON.stringify({ ...dump, errors })}`, {
      cause: error,
    })
  }
}

async function checkPhoneMode(page, harness, origin, mode) {
  const audit = async (label) => {
    const result = await auditControls(page)
    const small = result.controls.filter((control) => control.hit[0] < 44 || control.hit[1] < 44)
    check(`phone, ${label}: every control reaches 44px`, small.length === 0, JSON.stringify(small))
    const faint = result.texts.filter((text) => text.worst < 4.5)
    check(
      `phone, ${label}: the controls' text reads at 4.5:1 over any photo`,
      result.texts.length > 0 && faint.length === 0,
      JSON.stringify(faint.length > 0 ? faint : result.texts.length),
    )
  }
  for (const photoTone of ["light", "dark"]) {
    const label = `${mode} mode, ${photoTone} photo`
    await page.goto(`${origin}/?demo=model-check&slowdown=10&photo=${photoTone}`)
    await page.evaluate((dark) => document.documentElement.classList.toggle("dark", dark), mode === "dark")
    await page.getByTestId("scan").getByRole("button", { name: "Make 3D" }).waitFor()
    await audit(`${label}, photo`)
    if (shots)
      await page
        .getByTestId("scan")
        .screenshot({ path: join(shots, `model-scan-phone-${mode}-${photoTone}-photo.png`) })
    await page.getByTestId("scan").getByRole("button", { name: "Make 3D" }).tap()
    await page
      .getByTestId("scan")
      .getByRole("progressbar")
      .waitFor({ timeout: 45_000 * cpuRate })
    await audit(`${label}, working`)
    await untilReady(page, `phone, ${label}`)
    await harness.settleAnimations({ fonts: false })
    await audit(`${label}, ready`)
    if (shots)
      await page
        .getByTestId("scan")
        .screenshot({ path: join(shots, `model-scan-phone-${mode}-${photoTone}-ready.png`) })
  }
  await page.goto(`${origin}/?demo=model-check&fail&photo=dark`)
  await page.evaluate((dark) => document.documentElement.classList.toggle("dark", dark), mode === "dark")
  await page.getByTestId("scan").getByRole("button", { name: "Make 3D" }).tap()
  await page
    .getByTestId("scan")
    .getByRole("button", { name: "Try again" })
    .waitFor({ timeout: 45_000 * cpuRate })
  await audit(`${mode} mode, error`)
  // Perf: release the phone tab's SwiftShader WebGL context before Phase 2 starts on desktop lanes.
  await page.goto("about:blank")
}

await withShowcaseE2E(
  async ({ e2e, origin }) => {
    // Perf: pair desktop viewer + chunk flows with phone touch audits (1 desktop + 1 phone = 2 SwiftShader tabs),
    // then run the 4 remaining desktop scan/overflow flows across 2 desktop lanes with zero idle lane time.
    await e2e.assertFlows([
      {
        id: "chunk-defer",
        autoReset: false,
        async run({ page, harness }) {
          for (const demo of ["image-scan-check", "page"]) {
            const requests = trackRequests(page)
            await page.goto(`${origin}/?demo=${demo}`)
            await rendered(page)
            await harness.settleAnimations({ fonts: false })
            requests.stop()
            const loaded = requests.urls.filter((url) => threeChunk.test(url))
            check(`?demo=${demo} loads no three.js chunk`, loaded.length === 0, loaded.join(", "))
          }

          await page.setViewportSize({ width: 1440, height: 900 })
          const requests = trackRequests(page)
          await page.goto(origin)
          await page
            .getByRole("heading", { name: "Model viewer" })
            .waitFor({ state: "attached", timeout: 60_000 * cpuRate })
          const early = requests.urls.filter((url) => threeChunk.test(url))
          check(
            "the showcase defers the three.js chunk while the viewer is off screen",
            early.length === 0,
            early.join(", "),
          )
          // Spec: the home page keeps laying out its sections as they mount, which can move the viewer away again.
          await page.waitForFunction(
            () => {
              const heading = [...document.querySelectorAll("h2, h3")].find((h) => h.textContent === "Model viewer")
              heading?.scrollIntoView({ block: "start" })
              return [...document.querySelectorAll("[data-slot=model-viewer]")].some(
                (v) => v.dataset.status === "ready",
              )
            },
            undefined,
            { timeout: 60_000 * cpuRate, polling: 250 },
          )
          requests.stop()
          check(
            "scrolled near, the viewer loads its chunk and the model",
            requests.urls.some((url) => /model-viewer-scene/.test(url)) &&
              requests.urls.some((url) => url.endsWith(".glb")),
          )
        },
      },
      {
        id: "viewer-lifecycle",
        autoReset: false,
        async run({ page, harness }) {
          await open(page, { width: 1440 })
          await viewerReady(page, harness)
          const playing = await drawsOverFrames(page, 30)
          check("a playing clip keeps drawing", playing >= 20, `${String(playing)} draws in 30 frames`)

          await page.getByTestId("spacer").evaluate((element) => element.scrollIntoView({ block: "end" }))
          await untilStill(page)
          const away = await drawsDuring(page, 1000)
          check("off screen, the canvas draws nothing", away.all === 0, JSON.stringify(away))
          const beforeBack = (await draws(page)).all
          await page.evaluate(() => window.scrollTo(0, 0))
          await page.waitForFunction((before) => globalThis.modelDraws.all > before, beforeBack, {
            timeout: 10_000 * cpuRate,
          })
          check("back in view, it draws again", (await drawsOverFrames(page, 20)) >= 10)

          await page.evaluate(() => {
            Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" })
            Object.defineProperty(document, "hidden", { configurable: true, get: () => true })
            document.dispatchEvent(new Event("visibilitychange"))
          })
          await untilStill(page)
          const hidden = await drawsDuring(page, 1000)
          check("in a hidden tab, the canvas draws nothing", hidden.all === 0, JSON.stringify(hidden))
          await page.evaluate(() => {
            Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" })
            Object.defineProperty(document, "hidden", { configurable: true, get: () => false })
            document.dispatchEvent(new Event("visibilitychange"))
          })

          {
            const first = await probe(page, "expr.jawOpen")
            await page.waitForFunction(
              (prev) => globalThis.modelProbes?.viewer?.clipState()?.time !== prev,
              first?.time,
              { timeout: 10_000 * cpuRate },
            )
            const later = await probe(page, "expr.jawOpen")
            check(
              "the idle clip plays",
              first?.clip === "idle" && later.time !== first.time,
              JSON.stringify([first, later]),
            )
            await page.getByTestId("viewer").getByRole("combobox", { name: "Animation" }).selectOption("wave")
            await page.waitForFunction(() => globalThis.modelProbes?.viewer?.clipState()?.name === "wave", undefined, {
              timeout: 10_000 * cpuRate,
            })
            const wave = await probe(page, "expr.jawOpen")
            await page.waitForFunction(
              (prev) => globalThis.modelProbes?.viewer?.clipState()?.time !== prev,
              wave?.time,
              { timeout: 10_000 * cpuRate },
            )
            const waving = await probe(page, "expr.jawOpen")
            check(
              "the wave clip plays",
              wave?.clip === "wave" && waving.time !== wave.time,
              JSON.stringify([wave, waving]),
            )
            check("waving keeps drawing", (await drawsOverFrames(page, 20)) >= 10)
            if (shots) await page.getByTestId("viewer").screenshot({ path: join(shots, "model-viewer-wave.png") })
          }

          await page.getByRole("button", { name: "Play animation" }).click()
          await untilStill(page)
          const idle = await drawsDuring(page, 1000)
          check("paused and still, the canvas draws nothing", idle.all === 0, JSON.stringify(idle))
          {
            await page.getByTestId("viewer").getByRole("combobox", { name: "Animation" }).selectOption("idle")
            await untilStill(page)
            const rest = await probe(page, "expr.jawOpen")
            check(
              "a clip chosen while paused shows its first frame",
              rest?.clip === "idle" && rest.time === 0,
              JSON.stringify(rest),
            )
            if (shots)
              await page.getByTestId("viewer").screenshot({ path: join(shots, "model-viewer-paused-idle.png") })
          }
          const commitsBefore = await page.evaluate(() => globalThis.reactCommits)
          const drawsBefore = await draws(page)
          await page.getByRole("button", { name: "Morph", exact: true }).click()
          await page.waitForFunction((before) => globalThis.modelDraws.all > before, drawsBefore.all, {
            timeout: 10_000 * cpuRate,
          })
          await untilStill(page)
          const morphDraws = (await draws(page)).all - drawsBefore.all
          const commits = (await page.evaluate(() => globalThis.reactCommits)) - commitsBefore
          check("morphing draws frame after frame", morphDraws > 10, String(morphDraws))
          check(
            "morphing commits React once, not per frame",
            commits <= 3,
            `${String(commits)} commits, ${String(morphDraws)} draws`,
          )
          const settled = await drawsDuring(page, 800)
          check("once the weights arrive, drawing stops", settled.all === 0, JSON.stringify(settled))
          {
            const jaw = await probe(page, "expr.jawOpen")
            check(
              "an expression reaches the mesh multiplied by the GLB's extras.targetScales",
              jaw?.weight === 1 && Math.abs(jaw.influence - jaw.scale) < 1e-6 && jaw.scale < 0.5,
              JSON.stringify(jaw),
            )
            if (shots) await page.getByTestId("viewer").screenshot({ path: join(shots, "model-viewer-morphed.png") })
            const unmorphBefore = (await draws(page)).all
            await page.getByRole("button", { name: "Unmorph" }).click()
            await page.waitForFunction((before) => globalThis.modelDraws.all > before, unmorphBefore, {
              timeout: 10_000 * cpuRate,
            })
            await untilStill(page)
            const back = await probe(page, "expr.jawOpen")
            check("unmorphed, the expression goes back to 0", back?.influence === 0, JSON.stringify(back))
          }

          {
            const requests = trackRequests(page)
            const swapCommitsBefore = await page.evaluate(() => globalThis.reactCommits)
            const swapDrawsBefore = await draws(page)
            await page.evaluate(() => {
              globalThis.rigBeforeSwap = globalThis.modelProbes?.viewer
            })
            await page.getByRole("button", { name: "Swap model" }).click()
            await page.waitForFunction(() => globalThis.modelProbes?.viewer !== globalThis.rigBeforeSwap)
            await untilStill(page)
            requests.stop()
            const swapDraws = (await draws(page)).all - swapDrawsBefore.all
            const swapCommits = (await page.evaluate(() => globalThis.reactCommits)) - swapCommitsBefore
            check(
              "a new model loads",
              requests.urls.some((url) => /character-cel-outline.*\.glb$/.test(url)),
            )
            check("the swap draws while the new model fades in", swapDraws > 10, String(swapDraws))
            check(
              "the swap commits React a few times, not per frame",
              swapCommits <= 8,
              `${String(swapCommits)} commits, ${String(swapDraws)} draws`,
            )
            const after = await drawsDuring(page, 800)
            check("once swapped, drawing stops", after.all === 0, JSON.stringify(after))
          }

          await page.getByTestId("viewer").locator("[data-slot=model-viewer-stage]").focus()
          await page.keyboard.press("ArrowRight")
          // Spec: the camera's glide advances at most 50 ms a frame and writes `data-camera` once it settles, so on
          // software GL, where a frame can take hundreds of ms, the wait follows the frame rate, not a fixed 5 s.
          await page.waitForFunction(
            () => document.querySelector("[data-testid=viewer] canvas")?.dataset.camera === "-15.0 0.0 1.00",
            undefined,
            { timeout: 30_000 * cpuRate },
          )
          check("an arrow turns the camera 15°", true)
        },
      },
      {
        id: "phone-light",
        profile: "phone",
        autoReset: false,
        run: ({ page, harness }) => checkPhoneMode(page, harness, origin, "light"),
      },
      {
        id: "phone-dark",
        profile: "phone",
        autoReset: false,
        run: ({ page, harness }) => checkPhoneMode(page, harness, origin, "dark"),
      },
    ])

    await e2e.assertFlows([
      {
        id: "scan-detecting",
        autoReset: false,
        async run({ page }) {
          {
            await open(page, { width: 1440, query: "&hold=detecting" })
            await page.getByRole("button", { name: "Make 3D" }).focus()
            await page.keyboard.press("Enter")
            await scanRoot(page).and(page.locator("[data-stage=detecting]")).waitFor()
            const scan = page.getByTestId("scan")
            check(
              "while a run goes, Make 3D is gone",
              (await scan.getByRole("button", { name: "Make 3D" }).count()) === 0,
            )
            const focused = () => page.evaluate(() => document.activeElement?.textContent?.trim())
            check("starting moves focus to Cancel", (await focused()) === "Cancel", await focused())
            await page.keyboard.press("Enter")
            await scanRoot(page).and(page.locator("[data-stage=photo]")).waitFor()
            check("cancelling moves focus back to Make 3D", (await focused()) === "Make 3D", await focused())
          }

          for (const query of ["", "&fit=cover&stage=1"]) {
            await open(page, { width: 1440, query: `${query}&hold=detecting` })
            await detectBoth(page)
            const placement = await pointPlacement(page)
            check("the points show while detecting", (await scanRoot(page).getAttribute("data-stage")) === "detecting")
            const label = placement.cover ? "cover in a square stage" : "contain"
            check(
              `9:16 photo, ${label}: points land on the photo's drawn box`,
              placement.worst < 1.5,
              placement.worst.toFixed(2),
            )
            const { face, body } = placement.groups
            check(
              `9:16 photo, ${label}: the face's contours and the body's skeleton draw as meshes`,
              face?.drawn >= 30 && face.lines >= 30 && body?.drawn >= 18 && body.lines >= 20,
              JSON.stringify(placement.groups),
            )
            if (shots)
              await page
                .getByTestId("scan")
                .screenshot({ path: join(shots, `model-scan-tall-${placement.cover ? "cover-" : ""}detecting.png`) })
          }

          for (const [query, from] of [
            ["", "mask"],
            ["&mask=off", "landmarks"],
          ]) {
            await open(page, { width: 1440, query: `${query}&hold=detecting` })
            await detectBoth(page)
            const person = await page
              .getByTestId("scan")
              .locator("[data-slot=model-scan-points]")
              .getAttribute("data-person")
            check(
              `${from}: the person comes from the ${from === "mask" ? "mask" : "landmarks' hull"}`,
              person === from,
              person,
            )
            const layers = await page.locator("[data-testid=scan] [data-slot=model-scan-points] > span").count()
            check(`${from}: the background dims around the person`, layers === 2, String(layers))
            if (shots) await page.getByTestId("scan").screenshot({ path: join(shots, `model-scan-person-${from}.png`) })
          }

          {
            await open(page, { width: 1440, query: "&controls=below" })
            const stage = await page.getByTestId("scan").locator("[data-slot=model-viewer-stage]").boundingBox()
            const row = await page.getByTestId("scan").locator("[data-slot=model-scan-controls]").boundingBox()
            check(
              "controls below: under the stage, Make 3D there",
              row.y >= stage.y + stage.height - 0.5 &&
                (await page.getByTestId("scan").getByRole("button", { name: "Make 3D" }).isVisible()),
              `${String(row.y)} vs ${String(stage.y + stage.height)}`,
            )
            if (shots) await page.getByTestId("scan").screenshot({ path: join(shots, "model-scan-below-photo.png") })
          }
        },
      },
      {
        id: "scan-errors-and-variants",
        autoReset: false,
        async run({ page, harness }) {
          for (const code of ["no-face", "webgl2-unavailable"]) {
            await open(page, { width: 1440, query: `&fail=${code}` })
            const seen = await runScan(page)
            const scan = page.getByTestId("scan")
            const retry = await scan.getByRole("button", { name: "Try again" }).count()
            check(`${code}: the run ends in the error stage`, seen.at(-1) === "error", seen.join(","))
            check(
              `${code}: ${code === "webgl2-unavailable" ? "no Retry, ModelViewer's no-WebGL line" : "Retry"} and Start over`,
              (code === "webgl2-unavailable"
                ? retry === 0 && (await scan.getByText("3D isn't available in this browser.").count()) > 0
                : retry === 1) && (await scan.getByRole("button", { name: "Start over" }).count()) === 1,
            )
          }

          await open(page, { width: 1440, query: "&slowdown=10&mask=off" })
          await runScan(page)
          await scanRoot(page)
            .and(page.locator("[data-intro=done]"))
            .waitFor({ timeout: 30_000 * cpuRate })
          {
            const cloud = await scanData(page)
            check(
              "without a mask, the landmarks' hull picks the cloud's pixels",
              Number(cloud.particles) > 2000 && cloud.person === "landmarks",
              JSON.stringify(cloud),
            )
          }

          await open(page, { width: 1440, query: "&slowdown=10", reducedMotion: "reduce" })
          const reducedBefore = (await draws(page)).points
          // Spec: building lasts a few hundred milliseconds of the replay, so its bar is read in the page as the stage changes.
          await scanRoot(page).evaluate((root) => {
            new MutationObserver(() => {
              if (root.dataset.stage !== "building") return
              const bar = root.querySelector("[role=progressbar]")
              globalThis.barWhileBuilding = Boolean(bar && bar.getClientRects().length > 0)
            }).observe(root, { attributes: true, attributeFilter: ["data-stage"] })
          })
          await runScan(page)
          await scanRoot(page)
            .and(page.locator("[data-intro=done]"))
            .waitFor({ timeout: 30_000 * cpuRate })
          const barWhileBuilding = await page.evaluate(() => globalThis.barWhileBuilding === true)
          await harness.nextFrame(2)
          check("reduced motion: the progress shows while building", barWhileBuilding)
          check("reduced motion: no cloud", (await draws(page)).points - reducedBefore === 0)
          check(
            "reduced motion: the camera jumps to the three-quarter view",
            (await scanCamera(page)) === "35.0 8.0 1.00",
          )
          check(
            "reduced motion: the clip waits, paused",
            (await toolbar(page).getByRole("button", { name: "Wave" }).getAttribute("aria-pressed")) === "false",
          )
        },
      },
      {
        id: "scan-full-and-late",
        autoReset: false,
        async run({ page }) {
          await open(page, { width: 1440, query: "&slowdown=10" })
          const points = { before: (await draws(page)).points }
          const stages = await runScan(page)
          check("the scan runs every stage", stages.join(",") === "detecting,building,refining,ready", stages.join(","))
          await scanRoot(page)
            .and(page.locator("[data-intro=done]"))
            .waitFor({ timeout: 30_000 * cpuRate })
          await page.waitForFunction(
            () => document.querySelector("[data-testid=scan] canvas")?.dataset.camera === "35.0 8.0 1.00",
            undefined,
            { timeout: 8000 * cpuRate },
          )
          check("the scan's camera ends at the three-quarter view", (await scanCamera(page)) === "35.0 8.0 1.00")
          points.after = (await draws(page)).points
          check(
            "the transition draws the cloud",
            points.after - points.before > 0,
            String(points.after - points.before),
          )
          {
            const cloud = await scanData(page)
            check(
              "the cloud flies the person's pixels, picked by the mask",
              Number(cloud.particles) > 2000 && cloud.person === "mask",
              JSON.stringify(cloud),
            )
          }
          {
            const scan = page.getByTestId("scan")
            check(
              "ready: one toolbar over the model, without the viewer's own bar",
              (await toolbar(page).isVisible()) &&
                (await scan.getByRole("group", { name: "3D view controls" }).count()) === 0,
            )
            check("ready: the style picker shows", await scan.getByRole("radiogroup", { name: "Style" }).isVisible())
            const tips = page.locator('[role="tooltip"]:visible')
            for (const name of ["Wave", "Download 3D model", "Start over"]) {
              await toolbar(page).getByRole("button", { name }).hover()
              const shown = await tips
                .filter({ hasText: name })
                .waitFor({ timeout: 3000 * cpuRate })
                .then(() => true)
                .catch(() => false)
              const tip = await tips.allTextContents()
              check(`ready: ${name} shows its name in a tooltip`, shown && tip.length === 1, JSON.stringify(tip))
              await page.mouse.move(0, 0)
              await tips.first().waitFor({ state: "hidden", timeout: 3000 * cpuRate })
            }
            await toolbar(page).getByRole("button", { name: "Download 3D model" }).click()
            check("ready: Download calls onDownload", (await scan.getAttribute("data-downloads")) === "1")
            const celModel = page
              .waitForRequest(/character-cel-outline.*\.glb$/, { timeout: 15_000 * cpuRate })
              .then(() => true)
              .catch(() => false)
            await scan.getByRole("radio", { name: "Cel outline" }).click()
            check("ready: another style loads its model", await celModel)
            await toolbar(page).getByRole("button", { name: "Wave" }).click()
            await untilStill(page)
            const still = (await draws(page)).all
            await page.evaluate(() => document.documentElement.classList.add("dark"))
            const themed = await page
              .waitForFunction((before) => globalThis.modelDraws.all > before, still, { timeout: 15_000 * cpuRate })
              .then(() => true)
              .catch(() => false)
            await page.evaluate(() => document.documentElement.classList.remove("dark"))
            check("a theme change redraws the floor in the new colours", themed)
            await toolbar(page).getByRole("button", { name: "Start over" }).click()
            await scanRoot(page).and(page.locator("[data-stage=photo]")).waitFor()
            check("Start over goes back to the photo", await scan.getByRole("button", { name: "Make 3D" }).isVisible())
          }

          {
            let photos = 0
            const hold = async (route) => {
              photos += 1
              // oxlint-disable-next-line eskais/no-fixed-wait -- simulated slow network: delays second photo response so the scene settles first
              if (photos >= 2) await new Promise((done) => setTimeout(done, 6000))
              await route.continue()
            }
            await page.route(/photo-body-[^/]*\.png$/, hold)
            await open(page, { width: 1440, query: "&slowdown=10&scan-only" })
            await page.getByRole("button", { name: "Make 3D" }).click()
            const late = await untilReady(page, "a late photo texture", [], 90_000).then(
              () => true,
              (error) => error.message,
            )
            await page.unroute(/photo-body-[^/]*\.png$/, hold)
            check(
              "a photo texture that loads after the scene is still starts the transition",
              late === true,
              String(late),
            )
          }
        },
      },
      {
        id: "overflow-matrix",
        autoReset: false,
        async run({ page, harness }) {
          for (const width of [390, 1440]) {
            for (const mode of ["light", "dark"]) {
              const label = `${String(width)} px ${mode}`
              await open(page, { width, mode })
              await viewerReady(page, harness)
              const result = await overflow(page)
              check(`${label}: nothing overflows`, !result.page && result.parts.length === 0, result.parts.join(", "))
              if (!shots) continue
              const viewerShot = (style) =>
                page
                  .getByTestId("viewer")
                  .screenshot({ path: join(shots, `model-viewer-${String(width)}-${mode}-${style}.png`) })
              await viewerShot("soft")
              await page.evaluate(() => {
                globalThis.rigBeforeShot = globalThis.modelProbes?.viewer
              })
              await page.getByRole("button", { name: "Swap model" }).click()
              await page.waitForFunction(() => globalThis.modelProbes?.viewer !== globalThis.rigBeforeShot)
              await untilStill(page)
              await viewerShot("cel")
              await page
                .getByTestId("scan")
                .screenshot({ path: join(shots, `model-scan-${String(width)}-${mode}-photo.png`) })
              await runScan(page, {
                capture: async (stage) => {
                  if (stage === "detecting")
                    await page.waitForFunction(
                      () =>
                        document.querySelectorAll("[data-testid=scan] [data-slot=model-scan-points] [data-source]")
                          .length === 2,
                      undefined,
                      { timeout: 20_000 },
                    )
                  // oxlint-disable-next-line eskais/no-fixed-wait -- manual --screenshots animation sampling offset
                  if (stage === "detecting") await page.waitForTimeout(1200)
                  // oxlint-disable-next-line eskais/no-fixed-wait -- manual --screenshots animation sampling offset
                  if (stage === "refining") await page.waitForTimeout(600)
                  await page
                    .getByTestId("scan")
                    .screenshot({ path: join(shots, `model-scan-${String(width)}-${mode}-${stage}.png`) })
                },
              })
              await scanRoot(page).and(page.locator("[data-intro=done]")).waitFor({ timeout: 30_000 })
              await untilStill(page)
              await page
                .getByTestId("scan")
                .screenshot({ path: join(shots, `model-scan-${String(width)}-${mode}-ready-settled.png`) })
              const after = await overflow(page)
              check(`${label}: nothing overflows once the scan is ready`, !after.page && after.parts.length === 0)
              await open(page, { width, mode, query: "&fail" })
              await runScan(page)
              await page
                .getByTestId("scan")
                .screenshot({ path: join(shots, `model-scan-${String(width)}-${mode}-error.png`) })
            }
          }

          if (shots) {
            await open(page, { width: 1440 })
            await runScan(page, {
              capture: async (stage) => {
                if (stage !== "building") return
                const frame = page.getByTestId("scan").locator("[data-slot=model-viewer-stage]")
                for (let index = 0; index < 16; index += 1) {
                  await frame.screenshot({
                    path: join(shots, `model-scan-transition-${String(index).padStart(2, "0")}.png`),
                  })
                  // oxlint-disable-next-line eskais/no-fixed-wait -- manual --screenshots filmstrip sampling interval
                  await page.waitForTimeout(120)
                }
              },
            })
          }
        },
      },
    ])
  },
  {
    route: "/?demo=blank",
    // Perf: cap software WebGL (SwiftShader) at 2 concurrent tabs on 4-vCPU CI runners to avoid shader-compile contention.
    lanes: 2,
    timeoutMs: 45_000 * cpuRate,
    requireHarness: false,
    freezeFlowAnimations: false,
    viewport: { width: 1440, height: 1000 },
    initScripts: [countDraws],
    profiles: {
      phone: {
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
        contextOptions: { hasTouch: true, isMobile: true },
      },
    },
    launchOptions: {
      args: process.argv.includes("--gpu") ? [] : ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
    },
  },
)

if (failures.length > 0) {
  console.error(`\n${String(failures.length)} model check(s) failed`)
  process.exit(1)
}
