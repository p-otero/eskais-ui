/* oxlint-disable no-await-in-loop -- each page or context is driven step by step */
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, relative, resolve } from "node:path"

import { JSDOM } from "jsdom"
import { chromium } from "playwright"

import { withSite } from "./site-browser.mjs"

const dist = resolve(import.meta.dirname, "..", "apps", "site", "dist")
const siteOrigin = "https://ui.eskais.com"
const formerOrigin = "p-otero.github.io"
const unlisted = ["/docs/", "/debug/viewport/"]
const shadcn = `shadcn@${JSON.parse(readFileSync(resolve(import.meta.dirname, "..", "package.json"), "utf8")).devDependencies.shadcn}`

const failures = []
const cards = new Set()
const fail = (scope, problem) => failures.push(`${scope}: ${problem}`)

function files(folder) {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name)
    return entry.isDirectory() ? files(path) : [path]
  })
}

const published = new Set(files(dist).map((file) => `/${relative(dist, file).replaceAll("\\", "/")}`))
const listed = [...readFileSync(join(dist, "sitemap.xml"), "utf8").matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) =>
  match[1].slice(siteOrigin.length),
)
const pages = new Map(
  [...listed, ...unlisted, "/404.html"].map((path) => {
    const file = path.endsWith("/") ? `${path}index.html` : path
    const html = readFileSync(join(dist, file), "utf8")
    return [path, { html, document: new JSDOM(html).window.document }]
  }),
)

function checkHead(path, document) {
  const content = (selector) => document.head.querySelector(selector)?.getAttribute("content") ?? ""
  const title = document.title
  const description = content('meta[name="description"]')
  if (title.length < 15) fail(path, `title "${title}"`)
  if (description.length < 60) fail(path, `description "${description}"`)
  const hidden = content('meta[name="robots"]') === "noindex"
  if (hidden !== ["/debug/viewport/", "/404.html"].includes(path)) {
    fail(path, `robots says ${hidden ? "noindex" : "index"}`)
  }
  const canonical = document.head.querySelector('link[rel="canonical"]')?.getAttribute("href")
  const expected = path === "/docs/" ? "/docs/installation/" : path
  if (!hidden && canonical !== siteOrigin + expected) fail(path, `canonical is ${canonical}`)
  if (hidden && canonical) fail(path, `has the canonical ${canonical}`)
  if (!hidden && content('meta[property="og:url"]') !== canonical) fail(path, "og:url isn't the canonical")
  const ownCard = !hidden && expected !== "/"
  const card = ownCard ? `${siteOrigin}/og${expected.slice(0, -1)}.png` : `${siteOrigin}/og.png`
  if (ownCard) cards.add(card.slice(siteOrigin.length))
  const article = !hidden && expected.startsWith("/docs/") && expected !== "/docs/components/"
  for (const [property, value] of [
    ["og:type", article ? "article" : "website"],
    ["og:title", title],
    ["og:description", description],
    ["og:image", card],
    ["og:image:width", "1200"],
    ["og:image:height", "630"],
  ]) {
    if (content(`meta[property="${property}"]`) !== value) fail(path, `${property} isn't "${value}"`)
  }
  if (!content('meta[property="og:image:alt"]')) fail(path, "og:image has no alt")
  if (content('meta[name="twitter:card"]') !== "summary_large_image") fail(path, "no large Twitter card")
  if (content('meta[name="twitter:image"]') !== card) fail(path, "twitter:image isn't og:image")
  if (document.head.querySelector('meta[name="twitter:site"], meta[name="twitter:creator"]')) {
    fail(path, "names an X account")
  }
  for (const media of ["light", "dark"]) {
    if (!content(`meta[name="theme-color"][media*="${media}"]`)) fail(path, `no ${media} theme-color`)
  }
  for (const rel of ["icon", "manifest", "apple-touch-icon"]) {
    if (!document.head.querySelector(`link[rel="${rel}"]`)) fail(path, `no ${rel} link`)
  }
  const icons = [...document.head.querySelectorAll('link[rel="icon"]')]
  if (icons[0]?.getAttribute("href") !== "/favicon.svg" || icons[0]?.getAttribute("type") !== "image/svg+xml") {
    fail(path, "the first icon isn't /favicon.svg")
  }
  if (!icons.some((icon) => icon.getAttribute("href") === "/favicon.ico" && !icon.hasAttribute("type"))) {
    fail(path, "no /favicon.ico fallback without a type")
  }
  const data = [...document.querySelectorAll('script[type="application/ld+json"]')].map((script) =>
    JSON.parse(script.textContent),
  )
  const types = data.flatMap((graph) => graph["@graph"].map((thing) => thing["@type"]))
  const wanted = hidden
    ? []
    : path === "/"
      ? ["WebSite", "SoftwareSourceCode"]
      : path === "/docs/components/"
        ? ["WebSite", "BreadcrumbList"]
        : expected === "/docs/installation/"
          ? ["WebSite", "TechArticle"]
          : ["WebSite", "BreadcrumbList", "TechArticle"]
  if (types.join() !== wanted.join()) fail(path, `structured data is ${types.join(", ") || "missing"}`)
}

function checkContent(path, document) {
  const root = document.getElementById("root")
  const headings = [...root.querySelectorAll("h1, h2, h3, h4, h5, h6")]
  const ones = headings.filter((heading) => heading.tagName === "H1")
  if (ones.length !== 1) fail(path, `${ones.length} h1 elements`)
  let level = 0
  for (const heading of headings) {
    const next = Number(heading.tagName.slice(1))
    if (level > 0 && next > level + 1) fail(path, `"${heading.textContent}" skips from h${level} to h${next}`)
    level = next
  }
  for (const image of root.querySelectorAll("img:not([alt])")) fail(path, `${image.getAttribute("src")} has no alt`)
  if (root.querySelectorAll("main").length > 1) fail(path, "several main landmarks")
  const main = root.querySelector("main")
  if (!main) return fail(path, "no main")
  const preview = root.querySelector('[data-slot="preview"]')
  const expected = document.head.querySelector('link[rel="expect"][blocking="render"]')?.getAttribute("href")
  const awaited = expected && document.getElementById(expected.slice(1))
  if (preview && !(awaited && preview.compareDocumentPosition(awaited) & preview.DOCUMENT_POSITION_FOLLOWING)) {
    fail(path, "the first paint doesn't wait for the example, which moves while the page is parsed")
  }
  if (expected && !awaited) fail(path, `the first paint waits for ${expected}, which isn't on the page`)
  const text = main.textContent.replaceAll(/\s+/g, " ")
  if (listed.includes(path) && text.length < 600) fail(path, `only ${text.length} characters of text`)
  if (!root.querySelector('[data-slot="topbar"] a[href="/"]')) fail(path, "no header with a link home")
  const component = /^\/docs\/components\/(.+)\/$/.exec(path)?.[1]
  if (!component) return
  if (!text.includes(`${shadcn} add @eskais/${component}`)) fail(path, "no install command")
  for (const id of ["installation", "usage", "api", "agents"]) {
    if (!main.querySelector(`h2#${id}`)) fail(path, `no ${id} section`)
  }
  if (!main.querySelector('section[aria-labelledby="api"] :is(table, code, a, h3)')) fail(path, "no API")
  if (root.querySelector('[data-slot="spinner"]') && text.includes("Loading example")) fail(path, "a loading example")
}

const ownLinks = (document) =>
  [...document.querySelectorAll("#root a[href]")]
    .filter((link) => !link.closest('[data-slot="preview"]'))
    .map((link) => link.getAttribute("href"))

function checkLinks(path, document) {
  for (const href of ownLinks(document)) {
    if (/^(https?:|mailto:)/.test(href)) {
      if (href.startsWith(siteOrigin)) fail(path, `${href} should be a path`)
      continue
    }
    const [target, hash] = href.split("#")
    const page = target === "" ? path : target
    if (!pages.has(page) && !published.has(page)) {
      fail(path, `${href} leads nowhere`)
      continue
    }
    if (hash && !pages.get(page)?.document.getElementById(decodeURIComponent(hash))) fail(path, `${href} has no target`)
  }
  for (const element of document.querySelectorAll("link[href], script[src], img[src]")) {
    const url = element.getAttribute("href") ?? element.getAttribute("src")
    if (url.startsWith("/") && !pages.has(url) && !published.has(url)) fail(path, `${url} isn't published`)
    if (/^https?:/.test(url) && !url.startsWith(siteOrigin)) fail(path, `loads ${url}`)
    if (/^\.{1,2}\//.test(url)) fail(path, `${url} is relative`)
  }
}

function checkReach() {
  const seen = new Set(["/"])
  const queue = ["/"]
  for (const path of queue) {
    for (const href of ownLinks(pages.get(path).document)) {
      const target = href.split("#")[0]
      if (!pages.has(target) || seen.has(target)) continue
      seen.add(target)
      queue.push(target)
    }
  }
  for (const path of listed) if (!seen.has(path)) fail(path, "isn't reachable from the home page")
  console.log(`${seen.size} pages reachable by links from the home page`)
}

function checkFiles() {
  for (const file of published) {
    if (!/\.(html|js|css|xml|txt|md|webmanifest|json)$/.test(file)) continue
    if (readFileSync(join(dist, file), "utf8").includes(formerOrigin)) fail(file, `mentions ${formerOrigin}`)
  }
  for (const path of listed) if (!published.has(`${path}index.html`)) fail("sitemap.xml", `${path} isn't published`)
  const unexpected = [...published].filter(
    (file) => file.endsWith("/index.html") && !pages.has(file.slice(0, -"index.html".length)),
  )
  for (const file of unexpected) fail("sitemap.xml", `${file} is published but not known`)
  const manifest = JSON.parse(readFileSync(join(dist, "site.webmanifest"), "utf8"))
  for (const icon of manifest.icons) if (!published.has(`/${icon.src}`)) fail("site.webmanifest", `no ${icon.src}`)
  if (!readFileSync(join(dist, "robots.txt"), "utf8").includes(`Sitemap: ${siteOrigin}/sitemap.xml`)) {
    fail("robots.txt", "no sitemap")
  }
  if (statSync(join(dist, "og.png")).size > 300_000) fail("og.png", "over 300 kB")
  for (const card of cards) checkCard(card)
  const drawn = [...published].filter((file) => file.startsWith("/og/"))
  for (const file of drawn) if (!cards.has(file)) fail(file, "no page uses this social card")
  checkLastModified()
}

function checkCard(card) {
  if (!published.has(card)) {
    fail(card, "the social card isn't published")
    return
  }
  const file = readFileSync(join(dist, card))
  const size = `${file.readUInt32BE(16)}x${file.readUInt32BE(20)}`
  if (size !== "1200x630") fail(card, `is ${size}`)
  if (file.byteLength > 120_000) fail(card, `${file.byteLength} bytes, over 120 kB`)
}

// Spec: a shallow clone builds the sitemap without lastmod; with it, every page has a past date in W3C format.
function checkLastModified() {
  const sitemap = readFileSync(join(dist, "sitemap.xml"), "utf8")
  const dates = [...sitemap.matchAll(/<lastmod>([^<]+)<\/lastmod>/g)].map((match) => match[1])
  if (dates.length === 0) {
    console.log("sitemap.xml has no lastmod (a shallow clone)")
    return
  }
  if (dates.length !== listed.length) fail("sitemap.xml", `${dates.length} of ${listed.length} pages have a lastmod`)
  for (const date of dates) {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(date) || Date.parse(date) > Date.now()) {
      fail("sitemap.xml", `lastmod ${date}`)
    }
  }
}

const markdownOf = (path) => `${path.slice(0, -1)}.md`
const documented = listed.filter((path) => path.startsWith("/docs/") && path !== "/docs/components/")
const llmsBudget = 1_000_000

function prose(markdown) {
  let fence = ""
  const lines = markdown.split("\n").filter((line) => {
    const opening = /^(`{3,})/.exec(line)?.[1]
    if (fence === "" && opening) fence = opening
    else if (fence !== "" && line.trim() === fence) fence = ""
    else return fence === ""
    return false
  })
  return lines.join("\n").replaceAll(/(`+)[\s\S]*?\1/g, "")
}

function checkMarkdownLinks(scope, markdown) {
  for (const [, url] of markdown.matchAll(/\]\((https:\/\/ui\.eskais\.com[^)\s]*)\)/g)) {
    const [target] = url.slice(siteOrigin.length).split("#")
    if (!published.has(target) && !published.has(`${target}index.html`)) fail(scope, `${url} leads nowhere`)
  }
}

function checkMarkdown() {
  for (const path of documented) {
    const file = markdownOf(path)
    const { document } = pages.get(path)
    const alternate = document.head.querySelector('link[rel="alternate"][type="text/markdown"]')?.getAttribute("href")
    if (alternate !== siteOrigin + file) fail(path, `the Markdown alternate is ${alternate}`)
    if (!published.has(file)) {
      fail(file, "isn't published")
      continue
    }
    const markdown = readFileSync(join(dist, file), "utf8")
    const title = document.querySelector("#root h1")?.textContent.trim()
    if (markdown.trim().length < 300) fail(file, `only ${markdown.trim().length} characters`)
    if (!markdown.startsWith(`# ${title}\n`)) fail(file, `doesn't start with the page's title, "# ${title}"`)
    if (/<(div|span|section|button)[\s>]/.test(prose(markdown))) fail(file, "has markup outside code")
    checkMarkdownLinks(file, markdown)
    const component = /^\/docs\/components\/(.+)\/$/.exec(path)?.[1]
    if (!component) continue
    if (!markdown.includes(`${shadcn} add @eskais/${component}`)) fail(file, "no install command")
    for (const heading of ["## Installation", "## Usage", "## API reference", "## Agent actions"]) {
      if (!markdown.includes(`\n${heading}\n`)) fail(file, `no "${heading}"`)
    }
  }
  for (const path of ["/", "/docs/components/", "/404.html"]) {
    if (pages.get(path).document.head.querySelector('link[rel="alternate"][type="text/markdown"]')) {
      fail(path, "has a Markdown alternate but no .md")
    }
  }
  const index = readFileSync(join(dist, "llms.txt"), "utf8")
  if (!index.startsWith("# Eskais UI\n\n> ")) fail("llms.txt", "doesn't open with the site's name and summary")
  for (const path of documented) {
    if (!index.includes(`](${siteOrigin}${markdownOf(path)}): `)) fail("llms.txt", `doesn't list ${markdownOf(path)}`)
  }
  checkMarkdownLinks("llms.txt", index)
  const full = readFileSync(join(dist, "llms-full.txt"), "utf8")
  if (full.length > llmsBudget) fail("llms-full.txt", `${full.length} bytes, over ${llmsBudget}`)
  for (const path of documented) {
    if (!full.includes(`Source: ${siteOrigin}${markdownOf(path)}\n`))
      fail("llms-full.txt", `has no ${markdownOf(path)}`)
  }
  if (!readFileSync(join(dist, "robots.txt"), "utf8").includes(`${siteOrigin}/llms.txt`)) {
    fail("robots.txt", "doesn't point at llms.txt")
  }
  console.log(`${documented.length} Markdown pages, llms.txt and llms-full.txt (${full.length} bytes) read`)
}

function checkTitles() {
  for (const read of [
    (page) => page.document.title,
    (page) => page.document.querySelector("meta[name=description]").content,
  ]) {
    const seen = new Map()
    for (const path of listed) {
      const value = read(pages.get(path))
      if (seen.has(value)) fail(path, `"${value}" is also on ${seen.get(value)}`)
      seen.set(value, path)
    }
  }
}

async function checkHydration(browser, origin) {
  const queue = [...listed, ...unlisted]
  const worker = async () => {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      locale: "ja-JP",
      timezoneId: "America/New_York",
    })
    for (let path = queue.shift(); path !== undefined; path = queue.shift()) {
      const page = await context.newPage()
      const errors = []
      const loaded = []
      page.on("console", (message) => message.type() === "error" && errors.push(message.text()))
      page.on("pageerror", (error) => errors.push(error.message))
      page.on("request", (request) => loaded.push(request.url()))
      const response = await page.goto(origin + path.slice(1))
      if (response.status() !== 200) fail(path, `status ${response.status()}`)
      await page.waitForLoadState("load")
      await page.waitForFunction(() => !document.querySelector("[data-prerendered], [data-slot=client-only]"))
      await page.evaluate(() =>
        document.fonts.ready.then(
          () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
        ),
      )
      for (const error of errors) fail(path, `console ${error}`)
      // Security: the site sets no cookies, has no analytics and asks no third party; the photo scanner's models load
      // only once a person starts a scan.
      for (const url of loaded) {
        if (!url.startsWith(origin) && !/^(data|blob):/.test(url)) fail(path, `asks ${url} on load`)
        else if (/\.(bin|task|wasm)$|\/worker-[^/]*\.js$/.test(url)) fail(path, `loads the scanner's ${url} on load`)
      }
      if ((await context.cookies()).length > 0) fail(path, "sets a cookie")
      if (!(await page.locator("main h1").first().isVisible())) fail(path, "the h1 isn't visible once hydrated")
      await page.close()
    }
    await context.close()
  }
  await Promise.all(Array.from({ length: 6 }, () => worker()))
  console.log(`${listed.length + unlisted.length} pages hydrated`)
}

async function checkWithoutScripts(origin) {
  // Spec: only the browser's own setting reports `scripting: none` to style sheets; Playwright's option doesn't.
  const browser = await chromium.launch({ channel: "chrome", args: ["--blink-settings=scriptEnabled=false"] })
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  for (const path of ["", "docs/installation/", "docs/components/", "docs/components/button/"]) {
    await page.goto(origin + path)
    if (!(await page.locator("main h1").isVisible())) fail(`/${path}`, "without JavaScript the h1 isn't visible")
  }
  if (!(await page.getByText("export default function ButtonDemo").first().isVisible())) {
    fail("/docs/components/button/", "without JavaScript the example's code isn't visible")
  }
  await page.getByRole("navigation", { name: "Previous and next pages" }).getByRole("link").first().click()
  if (page.url() === `${origin}docs/components/button/`) fail("pager", "without JavaScript its links don't work")
  await browser.close()
  console.log("pages read without JavaScript")
}

const checkedFill = (page) =>
  page
    .locator('[data-slot="segmented-control-item"][data-checked]')
    .first()
    .evaluate(async (item) => {
      await Promise.all(item.getAnimations().map((animation) => animation.finished))
      return getComputedStyle(item).backgroundColor
    })

async function checkCheckedItem(browser, origin) {
  const page = await browser.newPage()
  await page.route("**/assets/*.js", (route) => route.abort())
  await page.goto(origin)
  if ((await checkedFill(page)) === "rgba(0, 0, 0, 0)") fail("/", "the checked segment has no fill before hydration")
  await page.unroute("**/assets/*.js")
  await page.goto(origin)
  // Spec: the item's own fill steps aside once the indicator is measured, which hydration does on its own schedule.
  const measured = await page
    .locator('[data-slot="segmented-control"]:has([data-slot="segmented-control-item"][data-checked])')
    .first()
    .locator('[data-slot="segmented-control-indicator"][style*="--segmented-control"]')
    .waitFor({ state: "attached", timeout: 30_000 })
    .then(
      () => true,
      () => false,
    )
  if (!measured) fail("/", "the segmented control's indicator is never measured")
  else if ((await checkedFill(page)) !== "rgba(0, 0, 0, 0)")
    fail("/", "the checked segment keeps its own fill under the indicator")
  await page.close()
}

async function checkNotFound(browser, origin) {
  await Promise.all(
    ["nothing", "docs/nothing/", "docs/components/nothing/at/all/"].map(async (path) => {
      const context = await browser.newContext()
      const page = await context.newPage()
      const errors = []
      const missing = []
      page.on("pageerror", (error) => errors.push(error.message))
      page.on("response", (response) => response.status() >= 400 && missing.push(new URL(response.url()).pathname))
      const response = await page.goto(origin + path, { waitUntil: "load" })
      await page.waitForFunction(() => !document.querySelector("[data-prerendered]"))
      if (response.status() !== 404) fail(`/${path}`, `status ${response.status()}`)
      if (missing.join() !== `/${path}`) fail(`/${path}`, `missing ${missing.join(", ")}`)
      for (const error of errors) fail(`/${path}`, error)
      await page.getByRole("heading", { level: 1, name: "Page not found" }).waitFor()
      await page.getByRole("link", { name: "Browse components" }).click()
      await page.waitForURL(`${origin}docs/components/`)
      await page.getByRole("heading", { level: 1, name: "Every component" }).waitFor()
      await page.goBack()
      if (!(await page.locator("main h1").textContent()).includes("Page not found"))
        fail(`/${path}`, "back shows another page")
      await context.close()
    }),
  )
  console.log("unknown addresses serve the not found page")
}

const painted = (page) =>
  page.evaluate(() => {
    const canvas = document.createElement("canvas").getContext("2d")
    canvas.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--background")
    canvas.fillRect(0, 0, 1, 1)
    const [red, green, blue] = canvas.getImageData(0, 0, 1, 1).data
    return {
      hydrated: document.querySelector("[data-prerendered]") === null,
      scheme: document.documentElement.dataset.colorScheme,
      theme: document.documentElement.dataset.theme ?? "default",
      density: document.documentElement.dataset.density ?? "default",
      background: `#${[red, green, blue].map((value) => value.toString(16).padStart(2, "0")).join("")}`,
      color: document.querySelector(
        `meta[name=theme-color][media*=${document.documentElement.classList.contains("dark") ? "dark" : "light"}]`,
      ).content,
    }
  })

async function checkFirstPaint(browser, origin) {
  await Promise.all(
    [
      [{}, "light", false],
      [{}, "dark", true],
      [{ "eskais-site-scheme": "dark", "eskais-site-theme": "glass" }, "light", true],
      [{ "eskais-site-scheme": "light" }, "dark", false],
      [{ "eskais-site-density": "compact" }, "light", false],
    ].map(async ([saved, system, dark]) => {
      const context = await browser.newContext({ colorScheme: system })
      await context.addInitScript((values) => {
        for (const [key, value] of Object.entries(values)) localStorage.setItem(key, value)
      }, saved)
      const page = await context.newPage()
      await page.route("**/assets/*.js", (route) => route.abort())
      await page.goto(`${origin}docs/components/button/`)
      const first = await painted(page)
      const scope = `first paint, ${system} system, ${JSON.stringify(saved)}`
      if (first.hydrated) fail(scope, "measured after hydration")
      if (first.scheme !== (saved["eskais-site-scheme"] ?? "system")) fail(scope, `scheme ${first.scheme}`)
      if (first.theme !== (saved["eskais-site-theme"] ?? "default")) fail(scope, `theme ${first.theme}`)
      if (first.density !== (saved["eskais-site-density"] ?? "default")) fail(scope, `density ${first.density}`)
      if (first.background !== first.color) fail(scope, `background ${first.background}, theme-color ${first.color}`)
      if (dark !== (first.background !== "#ffffff")) fail(scope, `background ${first.background}`)
      await context.close()
    }),
  )
  console.log("first paint follows the saved and the system appearance")
}

const savedLayout = {
  "eskais-site-density": "compact",
  "eskais-site-radius": "sm",
  "eskais-site-sidebar": "collapsed",
}

const savedLayoutBoxes = (page) =>
  page.evaluate(() => {
    const elements = [
      document.querySelector('nav[aria-label="Main"]'),
      ...document.querySelector("main table").rows[1].cells,
    ]
    const [nav, ...cells] = elements.map((element) => {
      const rect = element?.getBoundingClientRect()
      return rect && rect.width > 0 ? [rect.x, rect.y, rect.width].map(Math.round).join(",") : "hidden"
    })
    return { nav, cells: cells.join(" ") }
  })

// Spec: Chrome may paint a long page before it has parsed it all, and the table of contents comes after the article.
async function checkPrerenderedLayout(context, origin, scope) {
  const page = await context.newPage()
  await page.route("**/assets/*.js", (route) => route.abort())
  await page.goto(`${origin}docs/components/data-table/`)
  const prerendered = await savedLayoutBoxes(page)
  await page.evaluate(() =>
    document
      .querySelectorAll('[data-slot="docs-layout-columns"] > :not([data-slot="docs-layout-main"])')
      .forEach((element) => element.remove()),
  )
  const unparsed = await savedLayoutBoxes(page)
  if (unparsed.cells !== prerendered.cells) {
    fail(
      scope,
      `before the table of contents is parsed the table's cells are at ${unparsed.cells}, then ${prerendered.cells}`,
    )
  }
  await page.close()
  return prerendered
}

async function checkSavedLayout(browser, origin) {
  await Promise.all(
    [
      { width: 1440, height: 900 },
      { width: 390, height: 844 },
    ].map(async (viewport) => {
      const scope = `saved compact layout at ${viewport.width}px`
      const context = await browser.newContext({ viewport })
      await context.addInitScript((values) => {
        for (const [key, value] of Object.entries(values)) localStorage.setItem(key, value)
        globalThis.loadShifts = []
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            if (!entry.hadRecentInput) globalThis.loadShifts.push(entry.value)
          }
        }).observe({ type: "layout-shift", buffered: true })
      }, savedLayout)
      const prerendered = await checkPrerenderedLayout(context, origin, scope)
      const page = await context.newPage()
      await page.goto(`${origin}docs/components/data-table/`, { waitUntil: "load" })
      await page.waitForFunction(() => !document.querySelector("[data-prerendered]"))
      await page.evaluate(() =>
        document.fonts.ready.then(
          () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
        ),
      )
      const hydrated = await savedLayoutBoxes(page)
      for (const part of ["nav", "cells"]) {
        if (hydrated[part] !== prerendered[part]) {
          fail(scope, `hydration moved the ${part} from ${prerendered[part]} to ${hydrated[part]}`)
        }
      }
      const { density, radius, shift } = await page.evaluate(() => ({
        density: document.documentElement.dataset.density,
        radius: document.documentElement.dataset.radius,
        shift: globalThis.loadShifts.reduce((sum, value) => sum + value, 0),
      }))
      if (density !== "compact" || radius !== "sm") fail(scope, `density ${density}, radius ${radius}`)
      if (shift > 0.01) fail(scope, `the page shifted by ${shift.toFixed(4)} while it loaded`)
      await context.close()
    }),
  )
  console.log("a saved density, radius and sidebar don't move the prerendered page")
}

async function checkNavigation(browser, origin) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  await page.goto(`${origin}docs/components/button/#api`, { waitUntil: "load" })
  await page.waitForFunction(() => !document.querySelector("[data-prerendered]"))
  await page.evaluate(() => document.fonts.ready)
  const top = await page.locator("#api").evaluate((heading) => heading.getBoundingClientRect().top)
  if (top < 0 || top > 300) fail("/docs/components/button/#api", `the target is at ${top}px`)
  await page.evaluate(() => (window.sameDocument = true))
  await page.getByRole("link", { name: "Kbd", exact: true }).first().click()
  await page.getByRole("heading", { level: 1, name: "Kbd" }).waitFor()
  const head = () =>
    page.evaluate(() => ({
      title: document.title,
      canonical: document.querySelector("link[rel=canonical]")?.href,
      url: document.querySelector('meta[property="og:url"]')?.content,
      description: document.querySelector("meta[name=description]")?.content,
      same: window.sameDocument,
    }))
  await page.waitForFunction((title) => document.title === title, pages.get("/docs/components/kbd/").document.title)
  const shown = await head()
  const expected = pages.get("/docs/components/kbd/").document
  if (!shown.same) fail("client navigation", "reloaded the page")
  if (shown.canonical !== `${siteOrigin}/docs/components/kbd/`)
    fail("client navigation", `canonical ${shown.canonical}`)
  if (shown.url !== shown.canonical) fail("client navigation", `og:url ${shown.url}`)
  if (shown.description !== expected.querySelector("meta[name=description]").content) {
    fail("client navigation", `description ${shown.description}`)
  }
  await context.close()
  console.log("client navigation keeps the head in step")
}

for (const [path, { document }] of pages) {
  checkHead(path, document)
  checkContent(path, document)
  checkLinks(path, document)
}
checkTitles()
checkReach()
checkFiles()
checkMarkdown()
console.log(`${pages.size} prerendered pages read`)

await withSite(async ({ browser, origin }) => {
  await Promise.all([
    checkWithoutScripts(origin),
    checkCheckedItem(browser, origin),
    checkNotFound(browser, origin),
    checkFirstPaint(browser, origin),
    checkSavedLayout(browser, origin),
    checkNavigation(browser, origin),
  ])
  await checkHydration(browser, origin)
})

if (failures.length > 0) {
  console.error(`\n${failures.length} problems:\n${failures.join("\n")}`)
  process.exit(1)
}
console.log("Site pages check passed.")
