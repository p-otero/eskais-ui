import { mkdir, readFile, writeFile } from "node:fs/promises"
import { dirname } from "node:path"
import { fileURLToPath } from "node:url"

import { chromium, type Page } from "playwright"

type PageCard = { kicker: string; heading: string; description: string; address: string; file: string }

const root = fileURLToPath(new URL("../../../", import.meta.url))
const read = (path: string) => readFile(`${root}${path}`, "utf8")
const font = async (path: string) => (await readFile(`${root}node_modules/${path}`)).toString("base64")

/** A 1200 × 630 page in the site's theme and Geist, with `css` and `body` of its own. */
async function cardDocument(css: string, body: string) {
  const [theme, sans, mono] = await Promise.all([
    read("registry/styles/theme.css"),
    font("@fontsource-variable/geist/files/geist-latin-wght-normal.woff2"),
    font("@fontsource-variable/geist-mono/files/geist-mono-latin-wght-normal.woff2"),
  ])
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<style>${theme}</style>
<style>
@font-face { font-family: "Geist Variable"; font-weight: 100 900; src: url(data:font/woff2;base64,${sans}) }
@font-face { font-family: "Geist Mono Variable"; font-weight: 100 900; src: url(data:font/woff2;base64,${mono}) }
* { box-sizing: border-box; margin: 0 }
body { position: relative; overflow: hidden; width: 1200px; height: 630px; color: var(--foreground); font-family: "Geist Variable" }
${css}
</style>
<body>${body}</body>
</html>`
}

/** The brand mark and name, for the top of a card. */
const brand = async () => `<div class="brand">${await read("apps/site/src/brand/eskais-symbol.svg")}Eskais UI</div>`

const brandCss = `.brand { display: flex; align-items: center; gap: 16px; font-size: 34px; font-weight: 600; letter-spacing: -0.012em }
.brand svg { width: 52px }`

// Perf: a flat fill and one accent bar keep each PNG small; the site's own card spends its bytes on gradients.
const pageCss = `${brandCss}
body { display: flex; flex-direction: column; padding: 72px; background: var(--background); border-top: 12px solid var(--link-brand) }
.kicker { margin-top: auto; font: 500 24px "Geist Mono Variable"; letter-spacing: 0.12em; text-transform: uppercase; color: var(--link) }
h1 { margin-top: 20px; font-size: 84px; line-height: 1.06; font-weight: 650; letter-spacing: -0.03em; text-wrap: balance }
p { margin-top: 28px; max-width: 980px; font-size: 30px; line-height: 1.35; color: var(--muted-foreground); display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden }
.address { margin-top: 44px; font: 500 24px "Geist Mono Variable"; color: var(--muted-foreground) }`

const pageBody = (logo: string) => `${logo}<div class="kicker"></div><h1></h1><p></p><div class="address"></div>`

async function drawCard(page: Page, card: PageCard) {
  await page.evaluate(({ kicker, heading, description, address }) => {
    const texts = { ".kicker": kicker, h1: heading, p: description, ".address": address }
    for (const [selector, text] of Object.entries(texts)) {
      const element = document.querySelector(selector)
      if (element) element.textContent = text
    }
    const title = document.querySelector<HTMLElement>("h1")
    if (!title) return
    for (let size = 84; size >= 48; size -= 4) {
      title.style.fontSize = `${String(size)}px`
      if (title.scrollHeight <= size * 1.06 * 2 + 1 && title.scrollWidth <= title.clientWidth) break
    }
  }, card)
  await mkdir(dirname(card.file), { recursive: true })
  await writeFile(card.file, await page.screenshot())
}

/** Draws each page's card into its `file` with one browser page, shrinking a long heading to two lines. */
async function drawPageCards(cards: readonly PageCard[]) {
  if (cards.length === 0) return
  const browser = await chromium.launch({ channel: "chrome" })
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 })
    await page.setContent(await cardDocument(pageCss, pageBody(await brand())))
    await page.evaluate(() => document.fonts.ready)
    // oxlint-disable-next-line no-await-in-loop -- one browser page draws every card in turn
    for (const card of cards) await drawCard(page, card)
  } finally {
    await browser.close()
  }
}

export { brand, brandCss, cardDocument, drawPageCards }
export type { PageCard }
