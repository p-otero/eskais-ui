/* oxlint-disable no-await-in-loop -- each case is driven step by step on its own page */
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"

import { withSite } from "./site-browser.mjs"

// Security: only the synthetic photos, never a real person's. The engine's remote files come from local copies in
// `.cache/scan-assets`, downloaded once from their pinned URLs and checked by SHA-256.
const repo = resolve(import.meta.dirname, "..")
const siteRequire = createRequire(join(repo, "apps/site/package.json"))
const axePath = createRequire(import.meta.url).resolve("axe-core/axe.min.js")
const { pinnedAssets } = await import(pathToFileURL(siteRequire.resolve("@eskais/character")).href)
const cache = join(repo, ".cache", "scan-assets")
const photo = (kind) => join(repo, "test/fixtures/model/character", `photo-${kind}.png`)
const shotsArg = process.argv.find((arg) => arg.startsWith("--screenshots="))
const shots = shotsArg ? resolve(shotsArg.slice("--screenshots=".length)) : undefined
if (shots) mkdirSync(shots, { recursive: true })
const only = process.argv.find((arg) => arg.startsWith("--only="))?.slice("--only=".length)

const failures = []
function check(label, ok, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${detail === "" ? "" : `: ${detail}`}`)
  if (!ok) failures.push(label)
}

const remote = new Map(
  Object.entries(pinnedAssets)
    .filter(([name]) => !["annyModel", "hairModel"].includes(name))
    .map(([, asset]) => [asset.url, asset]),
)

async function localCopy({ url, sha256 }) {
  const file = join(cache, sha256)
  if (existsSync(file)) return readFileSync(file)
  const bytes = Buffer.from(await (await fetch(url)).arrayBuffer())
  if (createHash("sha256").update(bytes).digest("hex") !== sha256) throw new Error(`${url} isn't the pinned file`)
  mkdirSync(cache, { recursive: true })
  writeFileSync(file, bytes)
  return bytes
}

const typeOf = (url) =>
  url.endsWith(".wasm") ? "application/wasm" : url.endsWith(".js") ? "text/javascript" : "application/octet-stream"

const assets = join(repo, "apps/site/dist/assets")
const engineChunks = readdirSync(assets).filter(
  (file) => file.endsWith(".js") && readFileSync(join(assets, file), "utf8").includes("eskais-character-scan"),
)
if (engineChunks.length === 0) throw new Error("No chunk of the site starts the engine's worker: build the site first.")
const engineFile = {
  test: (url) => engineChunks.some((file) => url.endsWith(`/${file}`)) || /worker-|\.bin$|\.task$|\.wasm$/.test(url),
}

const countUrls = () => {
  globalThis.liveUrls = new Set()
  const { createObjectURL, revokeObjectURL } = URL
  URL.createObjectURL = (blob) => {
    const url = createObjectURL.call(URL, blob)
    globalThis.liveUrls.add(url)
    return url
  }
  URL.revokeObjectURL = (url) => {
    globalThis.liveUrls.delete(url)
    revokeObjectURL.call(URL, url)
  }
}

async function open(browser, origin, options = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 1100 }, ...options })
  await context.addInitScript(countUrls)
  const page = await context.newPage()
  page.setDefaultTimeout(20_000)
  const requests = []
  const errors = []
  page.on("console", (message) => {
    const ignored = /Failed to load resource|net::ERR|XNNPACK|GL Driver Message/.test(message.text())
    if (message.type() === "error" && !ignored) errors.push(message.text())
  })
  page.on("pageerror", (error) => errors.push(error.message))
  const hosts = { delayMs: 0, blocked: false }
  await context.route(
    (url) => url.origin !== new URL(origin).origin && !["blob:", "data:"].includes(url.protocol),
    async (route) => {
      const request = route.request()
      const asset = remote.get(request.url())
      requests.push({ url: request.url(), method: request.method(), body: request.postDataBuffer()?.length ?? 0 })
      if (!asset || hosts.blocked) return route.abort("blockedbyclient")
      if (hosts.delayMs > 0) await new Promise((done) => setTimeout(done, hosts.delayMs))
      await route
        .fulfill({
          body: await localCopy(asset),
          headers: { "access-control-allow-origin": "*", "content-type": typeOf(asset.url) },
        })
        .catch(() => undefined)
    },
  )
  page.on("request", (request) => {
    const url = new URL(request.url())
    if (url.origin !== new URL(origin).origin) return
    requests.push({ url: request.url(), method: request.method(), body: request.postDataBuffer()?.length ?? 0 })
  })
  await page.goto(`${origin}docs/components/model-scan/`)
  await page.waitForLoadState("networkidle")
  return { context, page, requests, errors, hosts }
}

const preview = (page) => page.locator("[data-slot=preview]")
const scan = (page) => preview(page).locator("[data-slot=model-scan]")
const stageIs = (page, name, timeout = 60_000) =>
  scan(page)
    .and(page.locator(`[data-stage=${name}]`))
    .waitFor({ timeout })
const button = (page, name) => preview(page).getByRole("button", { name, exact: true })

async function openPhotoTab(page) {
  await preview(page).getByRole("radio", { name: "Use your photo" }).click()
  await button(page, "Choose a photo: Face photo").waitFor()
}

async function choose(page, title, files) {
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    button(page, `Choose a photo: ${title}`).click(),
  ])
  await chooser.setFiles(files)
}

async function chooseBoth(page) {
  await choose(page, "Face photo", photo("face"))
  await button(page, "Make my character").waitFor()
  await choose(page, "Full-body photo (optional)", photo("body"))
  await button(page, "Remove: Full-body photo").waitFor()
}

const shot = (page, name) =>
  shots ? preview(page).screenshot({ path: join(shots, `photo-scan-${name}.png`) }) : undefined

async function overflows(page) {
  return page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)
}

async function axeProblems(page) {
  await page.addScriptTag({ path: axePath })
  return page.evaluate(async () => {
    const { violations } = await globalThis.axe.run("[data-slot=preview]", {
      rules: { "scrollable-region-focusable": { enabled: false } },
    })
    return violations.map(({ id, nodes }) => `${id}: ${nodes[0]?.html.slice(0, 120)}`)
  })
}

const file = (name, mimeType, buffer = Buffer.from("not a photo")) => ({ name, mimeType, buffer })

async function readyToolbar(page) {
  await stageIs(page, "ready")
  await preview(page).getByRole("toolbar", { name: "3D model controls" }).waitFor({ timeout: 60_000 })
}

const cases = {
  async "full scan, desktop"({ browser, origin }) {
    const opened = await open(browser, origin)
    const { context, page, requests, errors } = opened
    const foreign = () => requests.filter(({ url }) => new URL(url).origin !== new URL(origin).origin)
    check(
      "loading the page asks no third party",
      foreign().length === 0,
      foreign()
        .map(({ url }) => url)
        .join(", "),
    )
    check("loading the page loads nothing of the engine", !requests.some(({ url }) => engineFile.test(url)))
    check("the recorded demo is the default", await button(page, "Make 3D").isVisible())
    await openPhotoTab(page)
    await shot(page, "desktop-picker")
    await chooseBoth(page)
    await shot(page, "desktop-chosen")
    check("choosing photos loads nothing of the engine", !requests.some(({ url }) => engineFile.test(url)))
    check("choosing photos asks no third party", foreign().length === 0)
    const problems = await axeProblems(page)
    check("axe finds nothing over the chosen photos", problems.length === 0, problems.join(" | "))

    const before = await page.evaluate(async () => [
      localStorage.length,
      sessionStorage.length,
      document.cookie,
      (await indexedDB.databases()).length,
      (await caches.keys()).length,
    ])
    opened.hosts.delayMs = 600
    await page.evaluate(() => {
      globalThis.seen = { stages: [], texts: [], sources: {}, layers: 0 }
      const root = document.querySelector("[data-slot=preview] [data-slot=model-scan]")
      const read = () => {
        const { seen } = globalThis
        if (seen.stages.at(-1) !== root.dataset.stage) seen.stages.push(root.dataset.stage)
        const text = root.querySelector("[data-slot=model-scan-progress] [data-slot=progress-label]")?.textContent
        if (text && seen.texts.at(-1) !== text) seen.texts.push(text)
        for (const group of root.querySelectorAll("[data-slot=model-scan-points] [data-source]"))
          seen.sources[group.dataset.source] = Number(group.dataset.count)
        const layers = root.querySelectorAll("[data-slot=model-scan-points] > span").length
        seen.layers = Math.max(seen.layers, layers)
      }
      new MutationObserver(read).observe(root, {
        attributes: true,
        childList: true,
        subtree: true,
        characterData: true,
      })
    })
    await button(page, "Make my character").focus()
    await page.keyboard.press("Enter")
    await stageIs(page, "detecting")
    check(
      "starting moves focus to Cancel",
      (await page.evaluate(() => document.activeElement?.textContent)) === "Cancel",
    )
    await page.waitForFunction(() => globalThis.seen.texts.some((text) => text.startsWith("Downloading")))
    await shot(page, "desktop-progress")
    await page.waitForFunction(() => globalThis.seen.sources.face > 0, undefined, { timeout: 60_000 })
    await page.waitForTimeout(700)
    await shot(page, "desktop-face")
    await page.waitForFunction(() => globalThis.seen.sources.body > 0, undefined, { timeout: 60_000 })
    await page.waitForTimeout(1100)
    await shot(page, "desktop-body")
    await stageIs(page, "refining")
    await page.waitForTimeout(600)
    await shot(page, "desktop-refining")
    await readyToolbar(page)
    await page.waitForTimeout(800)
    await shot(page, "desktop-result")
    const seen = await page.evaluate(() => globalThis.seen)
    check("every stage runs", seen.stages.join(",") === "detecting,building,refining,ready", seen.stages.join(","))
    check(
      "the download's progress shows in MB",
      seen.texts.some((text) => /Downloading.*\d+ of 3\d MB/.test(text)),
    )
    check(
      "both photos' landmarks show",
      seen.sources.face > 400 && seen.sources.body > 20,
      JSON.stringify(seen.sources),
    )
    check("the mask dims the background", seen.layers === 2, String(seen.layers))

    const hosts = new Set(foreign().map(({ url }) => new URL(url).host))
    check(
      "only the two named hosts are asked",
      [...hosts].toSorted().join() === "cdn.jsdelivr.net,storage.googleapis.com",
      [...hosts].join(),
    )
    const sent = requests.filter(({ method, body }) => method !== "GET" || body > 0)
    check("nothing is sent: every request is a GET without a body", sent.length === 0, JSON.stringify(sent))
    const after = await page.evaluate(async () => [
      localStorage.length,
      sessionStorage.length,
      document.cookie,
      (await indexedDB.databases()).length,
      (await caches.keys()).length,
    ])
    check("nothing is stored", after.join() === before.join(), `${before.join()} then ${after.join()}`)

    opened.hosts.delayMs = 0
    const settled = requests.length
    for (const [label, id] of [
      ["Cel", "cel-outline"],
      ["Low poly", "low-poly"],
      ["Clay", "clay"],
    ]) {
      const shown = page.locator("[data-slot=preview] canvas")
      const was = await shown.screenshot()
      await preview(page).getByRole("radio", { name: label, exact: true }).click()
      await page.waitForTimeout(2500)
      check(`${label} restyles the character`, !was.equals(await shown.screenshot()))
      await shot(page, `desktop-style-${id}`)
    }
    const [download] = await Promise.all([page.waitForEvent("download"), button(page, "Download 3D model").click()])
    const glb = readFileSync(await download.path())
    check("the download is a GLB", glb.subarray(0, 4).toString() === "glTF", `${String(glb.length)} bytes`)
    check("the download names the chosen style", glb.includes('"clay"') && glb.includes('"wave"'))
    const asked = requests.slice(settled).filter(({ url }) => engineFile.test(url) || !url.startsWith(origin))
    check("restyling and saving download nothing of the engine", asked.length === 0, asked.map(({ url }) => url).join())

    await button(page, "Start over").click()
    await stageIs(page, "photo")
    await button(page, "Make my character").click()
    await readyToolbar(page)
    const again = requests.slice(settled).filter(({ url }) => engineFile.test(url))
    check("a second scan downloads nothing", again.length === 0, again.map(({ url }) => url).join(", "))

    check("the engine's worker runs", page.workers().length === 1, String(page.workers().length))
    await page.getByRole("link", { name: "Model Viewer", exact: true }).first().click()
    await page.getByRole("heading", { level: 1, name: "Model Viewer" }).waitFor()
    await page.waitForTimeout(1500)
    check("leaving stops the worker", page.workers().length === 0, String(page.workers().length))
    await page.waitForTimeout(9500)
    const urls = await page.evaluate(() => [...globalThis.liveUrls])
    check("leaving revokes every object URL", urls.length === 0, urls.join(", "))
    check("no console errors", errors.length === 0, errors.join(" | "))
    await context.close()
  },

  async "phone, face photo only"({ browser, origin }) {
    const { context, page, requests, errors } = await open(browser, origin, {
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
    })
    await openPhotoTab(page)
    await shot(page, "phone-picker")
    check("a touch screen offers the camera", await button(page, "Take a face photo").isVisible())
    const capture = await preview(page)
      .locator("input[type=file]")
      .evaluateAll((inputs) => inputs.map((input) => input.getAttribute("capture")).filter(Boolean))
    check("the cameras are the front and the back ones", capture.join() === "user,environment", capture.join())
    await choose(page, "Face photo", photo("face"))
    await button(page, "Make my character").waitFor()
    await shot(page, "phone-chosen")
    check("nothing overflows with a photo", !(await overflows(page)))
    await button(page, "Make my character").tap()
    await stageIs(page, "detecting")
    await page.waitForTimeout(400)
    await shot(page, "phone-progress")
    await readyToolbar(page)
    await page.waitForTimeout(800)
    await shot(page, "phone-result")
    check("nothing overflows with the result", !(await overflows(page)))
    check(
      "a phone takes the lite pose model",
      requests.some(({ url }) => url.includes("pose_landmarker_lite")) &&
        !requests.some(({ url }) => url.includes("pose_landmarker_full")),
    )
    const problems = await axeProblems(page)
    check("axe finds nothing over the result", problems.length === 0, problems.join(" | "))
    check("no console errors on the phone", errors.length === 0, errors.join(" | "))
    await context.close()
  },

  async "no face, then another photo"({ browser, origin }) {
    for (const [name, options] of [
      ["desktop", {}],
      ["phone", { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }],
    ]) {
      const { context, page } = await open(browser, origin, options)
      await openPhotoTab(page)
      await choose(page, "Face photo", photo("body"))
      await button(page, "Make my character").click()
      await stageIs(page, "error")
      check(
        `${name}: a photo without a close face says so`,
        await preview(page)
          .getByText(/No face found/)
          .isVisible(),
      )
      check(`${name}: Try again and Start over show`, await button(page, "Try again").isVisible())
      await page.waitForTimeout(300)
      await shot(page, `${name}-error`)
      await button(page, "Start over").click()
      await button(page, "Remove: Face photo").click()
      await choose(page, "Face photo", photo("face"))
      await button(page, "Make my character").click()
      await readyToolbar(page)
      check(`${name}: the next photo scans`, true)
      await context.close()
    }
  },

  async cancel({ browser, origin }) {
    const { context, page, hosts, requests } = await open(browser, origin)
    await openPhotoTab(page)
    await choose(page, "Face photo", photo("face"))
    hosts.delayMs = 4000
    await button(page, "Make my character").click()
    await preview(page)
      .getByText(/^Downloading/)
      .first()
      .waitFor()
    await button(page, "Cancel").click()
    await stageIs(page, "photo")
    await page.waitForTimeout(500)
    check("cancelling the download stops the worker", page.workers().length === 0, String(page.workers().length))
    check("cancelling goes back to the photo", await button(page, "Make my character").isVisible())
    hosts.delayMs = 0
    await button(page, "Make my character").click()
    await page.waitForFunction(
      () => document.querySelector("[data-slot=preview] [data-slot=model-scan-points] [data-source]"),
      undefined,
      { timeout: 60_000 },
    )
    await button(page, "Cancel").click()
    await stageIs(page, "photo")
    await page.waitForTimeout(4000)
    check("a scan cancelled halfway stays cancelled", (await scan(page).getAttribute("data-stage")) === "photo")
    const loaded = requests.length
    await button(page, "Make my character").click()
    await readyToolbar(page)
    check("after cancelling, the next scan runs", requests.length >= loaded)
    await context.close()
  },

  async "offline and blocked"({ browser, origin }) {
    const { context, page, hosts } = await open(browser, origin)
    await openPhotoTab(page)
    await choose(page, "Face photo", photo("face"))
    await button(page, "Make my character").waitFor()
    await context.setOffline(true)
    await button(page, "Make my character").click()
    await stageIs(page, "error")
    check(
      "offline says so",
      await preview(page)
        .getByText(/You're offline/)
        .isVisible(),
    )
    await context.setOffline(false)
    hosts.blocked = true
    await button(page, "Try again").click()
    await stageIs(page, "detecting")
    await stageIs(page, "error")
    check(
      "blocked hosts say so",
      await preview(page)
        .getByText(/didn't download/)
        .isVisible(),
    )
    hosts.blocked = false
    await button(page, "Try again").click()
    await readyToolbar(page)
    check("back online, Try again scans", true)
    await context.close()
  },

  async "photos it can't take"({ browser, origin }) {
    const { context, page } = await open(browser, origin)
    await openPhotoTab(page)
    await choose(page, "Face photo", file("IMG_0001.HEIC", "image/heic"))
    await preview(page)
      .getByText(/can't read HEIC photos/)
      .waitFor()
    await choose(page, "Face photo", file("broken.jpg", "image/jpeg"))
    await preview(page)
      .getByText(/can't be read as a photo/)
      .waitFor()
    await choose(page, "Face photo", file("huge.jpg", "image/jpeg", Buffer.alloc(41_000_000)))
    await preview(page)
      .getByText(/too large/)
      .waitFor()
    check("HEIC, unreadable and huge files say why", true)
    const large = await page.evaluate(
      async (source) => {
        const image = new Image()
        image.src = source
        await image.decode()
        const canvas = document.createElement("canvas")
        canvas.width = 5000
        canvas.height = 5000
        canvas.getContext("2d").drawImage(image, 0, 0, 5000, 5000)
        return canvas.toDataURL("image/jpeg", 0.8)
      },
      `data:image/png;base64,${readFileSync(photo("face")).toString("base64")}`,
    )
    await choose(page, "Face photo", file("large.jpg", "image/jpeg", Buffer.from(large.split(",")[1], "base64")))
    await preview(page).getByText("2048 × 2048").waitFor()
    check("a 25 megapixel photo is scaled down", true)
    await button(page, "Make my character").click()
    await readyToolbar(page)
    check("and scans", true)
    await context.close()
  },

  async "drop and swap demos"({ browser, origin }) {
    const { context, page } = await open(browser, origin)
    await openPhotoTab(page)
    const data = await page.evaluateHandle(
      (base64) => {
        const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
        const transfer = new DataTransfer()
        transfer.items.add(new File([bytes], "face.png", { type: "image/png" }))
        return transfer
      },
      readFileSync(photo("face")).toString("base64"),
    )
    const zone = preview(page).locator("[data-slot=file-input-dropzone]").first()
    for (const type of ["dragenter", "dragover", "drop"]) await zone.dispatchEvent(type, { dataTransfer: data })
    await button(page, "Make my character").waitFor()
    check("a dropped photo is taken", true)
    await button(page, "Make my character").click()
    await stageIs(page, "detecting")
    await preview(page).getByRole("radio", { name: "Recorded demo" }).click()
    await button(page, "Make 3D").waitFor()
    await page.waitForTimeout(1500)
    for (let wait = 0; wait < 20 && page.workers().length > 0; wait += 1) await page.waitForTimeout(250)
    const left = await page.evaluate(() => globalThis.liveUrls.size)
    check(
      "switching back mid-scan frees the worker and the photo",
      page.workers().length === 0 && left === 0,
      `${String(page.workers().length)} workers, ${String(left)} object URLs`,
    )
    await context.close()
  },
}

await withSite(
  async (site) => {
    for (const [name, run] of Object.entries(cases)) {
      if (only && !name.includes(only)) continue
      console.log(`\n${name}`)
      await run(site).catch((error) => check(name, false, error instanceof Error ? error.message : String(error)))
    }
  },
  { args: process.argv.includes("--gpu") ? [] : ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"] },
)

if (failures.length > 0) {
  console.error(`\n${String(failures.length)} photo scan check(s) failed`)
  process.exit(1)
}
