import { mkdir, readFile, writeFile } from "node:fs/promises"
import { resolve } from "node:path"

import { chromium } from "playwright"

const apps = resolve(import.meta.dirname, "..", "apps")
const brand = (name) => readFile(resolve(apps, "site", "src", "brand", name), "utf8")
const out = resolve(apps, "site", "public")
const showcase = resolve(apps, "showcase", "public")

const [small, appIcon] = await Promise.all([brand("eskais-symbol-small.svg"), brand("eskais-app-icon.svg")])

const ink = "#0a0a0a"
const paper = "#fafafa"

const inked = small.replace('fill="currentColor"', `fill="${ink}"`)

// Spec: favicons get no currentColor, so the SVG switches between ink and paper with the browser's scheme.
const favicon = small
  .replace(' fill="currentColor"', "")
  .replace("<path", `<style>path{fill:${ink}}@media(prefers-color-scheme:dark){path{fill:${paper}}}</style><path`)

const squareTile = appIcon.replace(/ rx="[^"]+"/, "")

const tile = (scale) =>
  squareTile
    .replace("<path", `<g transform="translate(128 128) scale(${scale}) translate(-128 -128)"><path`)
    .replace("</svg>", "</g></svg>")

const icoSizes = [16, 32, 48]

// Spec: an ICO can't follow the browser's scheme, so its ink symbol sits on a paper tile to show on a dark tab too.
const papered = inked
  .replace(
    "<path",
    `<rect width="256" height="256" rx="40" fill="${paper}"/><g transform="translate(128 128) scale(0.84) translate(-128 -128)"><path`,
  )
  .replace("</svg>", "</g></svg>")

// Spec: an ICO entry may hold a PNG as is; the fallback for browsers without SVG favicons.
function ico(images) {
  const directory = Buffer.alloc(6 + 16 * images.length)
  directory.writeUInt16LE(1, 2)
  directory.writeUInt16LE(images.length, 4)
  let offset = directory.length
  images.forEach(({ png, size }, index) => {
    const at = 6 + 16 * index
    directory.writeUInt8(size, at)
    directory.writeUInt8(size, at + 1)
    directory.writeUInt16LE(1, at + 4)
    directory.writeUInt16LE(32, at + 6)
    directory.writeUInt32LE(png.length, at + 8)
    directory.writeUInt32LE(offset, at + 12)
    offset += png.length
  })
  return Buffer.concat([directory, ...images.map(({ png }) => png)])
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
await Promise.all([out, showcase].map((folder) => writeFile(resolve(folder, "favicon.svg"), `${favicon.trim()}\n`)))

const browser = await chromium.launch({ channel: "chrome" })
try {
  const page = await browser.newPage({ deviceScaleFactor: 1 })
  const images = []
  // oxlint-disable-next-line no-await-in-loop -- one browser page draws every size in turn
  for (const size of icoSizes) images.push({ size, png: await rasterize(page, papered, size) })
  await writeFile(resolve(out, "favicon.ico"), ico(images))
  await writeFile(resolve(showcase, "favicon-32.png"), await rasterize(page, inked, 32))
  // Spec: iOS fills a transparent touch icon with black and rounds the corners itself, so it gets an opaque tile.
  const touch = await rasterize(page, tile(1), 180)
  await writeFile(resolve(out, "apple-touch-icon.png"), touch)
  await writeFile(resolve(showcase, "apple-touch-icon.png"), touch)
  await writeFile(resolve(out, "icon-192.png"), await rasterize(page, appIcon, 192))
  await writeFile(resolve(out, "icon-512.png"), await rasterize(page, appIcon, 512))
  // Spec: a maskable icon may be cut to a circle 80% of its side wide.
  await writeFile(resolve(out, "icon-maskable-512.png"), await rasterize(page, tile(0.88), 512))
} finally {
  await browser.close()
}
console.log(`Wrote the favicons and PNG icons to ${out} and ${showcase}`)
