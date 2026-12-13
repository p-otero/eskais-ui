/* oxlint-disable no-await-in-loop -- one browser at a time */
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import { withShowcase } from "./showcase-browser.mjs"

const posterWidth = 240
const quality = 0.6

const items = [
  { name: "safe-vault", stage: "safe-vault-stage" },
  { name: "vinyl-scrubber", stage: "vinyl-turntable" },
]

async function poster(page, name, stage) {
  await page.goto(new URL(`/?demo=${name}`, page.url()).href)
  await page.locator("[data-renderer=webgl]").first().waitFor({ timeout: 20_000 })
  await page.addStyleTag({
    content: `
      *, *::before, *::after { visibility: hidden; background: none !important; transition: none !important; border-radius: 0 !important; }
      [data-slot="${stage}"] canvas { visibility: visible; opacity: 1 !important; }
    `,
  })
  await page.waitForTimeout(600)
  const frame = await page.locator(`[data-slot="${stage}"] canvas`).screenshot({ omitBackground: true })
  return page.evaluate(
    async ({ source, width, webpQuality }) => {
      const image = new Image()
      image.src = source
      await image.decode()
      const height = Math.round((width * image.naturalHeight) / image.naturalWidth)
      const bitmap = await createImageBitmap(image, { resizeWidth: width, resizeHeight: height, resizeQuality: "high" })
      const canvas = document.createElement("canvas")
      canvas.width = width
      canvas.height = height
      const context = canvas.getContext("2d")
      context.drawImage(bitmap, 0, 0)
      context.filter = "blur(1px)"
      context.drawImage(bitmap, 0, 0)
      return canvas.toDataURL("image/webp", webpQuality)
    },
    { source: `data:image/png;base64,${frame.toString("base64")}`, width: posterWidth, webpQuality: quality },
  )
}

await withShowcase(async (page) => {
  for (const { name, stage } of items) {
    const url = await poster(page, name, stage)
    const file = join(import.meta.dirname, "..", "registry", "styles", `${name}.css`)
    const css = readFileSync(file, "utf8")
    const rule = new RegExp(`(\\[data-slot="${stage}"\\]::before \\{[^}]*?background: )(?:url\\("[^"]*"\\) )?center`)
    if (!rule.test(css)) throw new Error(`${name}.css has no poster rule`)
    writeFileSync(file, css.replace(rule, `$1url("${url}") center`))
    console.log(`${name}: ${String(url.length)} characters`)
  }
})
