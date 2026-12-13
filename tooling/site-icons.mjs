import { mkdir, readFile, writeFile } from "node:fs/promises"
import { resolve } from "node:path"

import { chromium } from "playwright"

const site = resolve(import.meta.dirname, "..", "apps", "site")
const out = resolve(site, "public")
const symbol = await readFile(resolve(site, "src", "brand", "eskais-symbol.svg"), "utf8")

const [, , width, height] = /viewBox="([^"]+)"/.exec(symbol)[1].split(" ").map(Number)
const path = / d="([^"]+)"/.exec(symbol)[1]

function square({ padding, background, color, style = "" }) {
  const side = Math.round(width / (1 - 2 * padding))
  const x = Math.round((side - width) / 2)
  const y = Math.round((side - height) / 2)
  const fill = background ? `<rect width="${side}" height="${side}" fill="${background}"/>` : ""
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${side} ${side}">`,
    style,
    fill,
    `<path transform="translate(${x} ${y})" d="${path}" fill="${color}" stroke="${color}" stroke-width="40" stroke-linejoin="round"/>`,
    `</svg>`,
  ].join("")
}

// Spec: favicons get no currentColor, so the SVG switches between black and white with the browser's scheme.
const favicon = square({
  padding: 0.04,
  color: "#000",
  style: "<style>path{fill:#000;stroke:#000}@media(prefers-color-scheme:dark){path{fill:#fff;stroke:#fff}}</style>",
})

// Spec: an ICO entry may hold a PNG as is; a 32px fallback for browsers without SVG favicons.
function ico(png, size) {
  const header = Buffer.alloc(22)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(1, 4)
  header.writeUInt8(size, 6)
  header.writeUInt8(size, 7)
  header.writeUInt16LE(1, 10)
  header.writeUInt16LE(32, 12)
  header.writeUInt32LE(png.length, 14)
  header.writeUInt32LE(header.length, 18)
  return Buffer.concat([header, png])
}

async function rasterize(page, svg, size) {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(
    `<style>html,body{margin:0;background:transparent}img{display:block}</style><img src="data:image/svg+xml,${encodeURIComponent(svg)}" width="${size}" height="${size}">`,
  )
  await page.locator("img").evaluate((image) => image.decode())
  return page.screenshot({ omitBackground: true })
}

await mkdir(out, { recursive: true })
await writeFile(resolve(out, "favicon.svg"), `${favicon}\n`)

const browser = await chromium.launch({ channel: "chrome" })
try {
  const page = await browser.newPage({ deviceScaleFactor: 1 })
  const small = await rasterize(page, square({ padding: 0.04, color: "#000" }), 32)
  await writeFile(resolve(out, "favicon.ico"), ico(small, 32))
  // Spec: iOS fills a transparent touch icon with black and rounds the corners itself, so it gets an opaque tile.
  await writeFile(
    resolve(out, "apple-touch-icon.png"),
    await rasterize(page, square({ padding: 0.18, background: "#fff", color: "#000" }), 180),
  )
  const tile = { background: "#fff", color: "#000" }
  const icon = square({ padding: 0.1, ...tile })
  await writeFile(resolve(out, "icon-192.png"), await rasterize(page, icon, 192))
  await writeFile(resolve(out, "icon-512.png"), await rasterize(page, icon, 512))
  // Spec: a maskable icon may be cut to a circle 80% of its side wide.
  await writeFile(resolve(out, "icon-maskable-512.png"), await rasterize(page, square({ padding: 0.24, ...tile }), 512))
} finally {
  await browser.close()
}
console.log(`Wrote favicon.svg, favicon.ico and the PNG icons to ${out}`)
