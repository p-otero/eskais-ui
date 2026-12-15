import { pathToFileURL } from "node:url"

import { openPage, withSite } from "./site-browser.mjs"

const viewports = [
  { width: 1280, height: 900 },
  { width: 1100, height: 900 },
  { width: 390, height: 844 },
]
const schemes = ["light", "dark"]

function tileProblems(page) {
  return page.evaluate(() => {
    const problems = []
    const breakAfter = /[-/.]$/
    // oxlint-disable-next-line unicorn/consistent-function-scoping -- page.evaluate sends only this function to the page
    const scrolledAway = (element, box, stop) => {
      for (let node = element.parentElement; node && node !== stop; node = node.parentElement) {
        const style = getComputedStyle(node)
        if (style.overflowY !== "auto" && style.overflowY !== "scroll") continue
        const edge = node.getBoundingClientRect()
        if (box.top < edge.top - 1 || box.bottom > edge.bottom + 1) return true
      }
      return false
    }
    // oxlint-disable-next-line unicorn/consistent-function-scoping -- page.evaluate sends only this function to the page
    const visuallyHidden = (element) => {
      for (let node = element; node; node = node.parentElement) {
        const style = getComputedStyle(node)
        if (style.clip !== "auto" || style.clipPath !== "none") return true
        if (style.position === "absolute" && node.offsetWidth <= 1) return true
      }
      return false
    }
    for (const tile of document.querySelectorAll('[role="tabpanel"]:not([hidden]) [data-slot="gallery-tile"]')) {
      const name = tile.querySelector("h4")?.textContent ?? "tile"
      const viewport = tile.querySelector('[data-slot="scroll-area-viewport"]')
      if (!viewport) {
        problems.push(`${name}: no demo`)
        continue
      }
      const overflow = viewport.scrollWidth - viewport.clientWidth
      if (overflow > 1) problems.push(`${name}: the demo is ${overflow}px wider than the tile`)

      const controls = [
        ...viewport.querySelectorAll("button, a[href], input, [role='button'], [role='switch'], [role='radio']"),
      ].filter((control) => control.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
      const walker = document.createTreeWalker(viewport, NodeFilter.SHOW_TEXT)
      const range = document.createRange()
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const parent = node.parentElement
        if (!parent || parent.closest("svg, style, script, select, pre, code")) continue
        if (!parent.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || visuallyHidden(parent))
          continue
        const parentStyle = getComputedStyle(parent)
        if (parentStyle.whiteSpace.startsWith("pre") || parentStyle.textOverflow === "ellipsis") continue
        const text = node.textContent ?? ""
        if (text.trim() === "") continue
        range.selectNodeContents(node)
        const box = range.getBoundingClientRect()
        if (scrolledAway(parent, box, viewport)) continue
        for (let ancestor = parent; ancestor && ancestor !== viewport; ancestor = ancestor.parentElement) {
          const style = getComputedStyle(ancestor)
          if (style.overflowX === "auto" || style.overflowX === "scroll") break
          if (style.overflowX === "visible" || style.textOverflow === "ellipsis" || style.webkitLineClamp !== "none")
            continue
          const edge = ancestor.getBoundingClientRect()
          const clipped = Math.max(box.right - edge.right, edge.left - box.left)
          if (clipped > 1) {
            const slot = ancestor.getAttribute("data-slot") ?? ancestor.tagName.toLowerCase()
            problems.push(`${name}: ${slot} clips ${Math.round(clipped)}px of "${text.trim().slice(0, 40)}"`)
            break
          }
        }
        const lineBoxes = [...range.getClientRects()]
        for (const control of controls) {
          if (control.contains(parent)) continue
          const edge = control.getBoundingClientRect()
          const covered = lineBoxes.some((line) => {
            const width = Math.min(line.right, edge.right) - Math.max(line.left, edge.left)
            const height = Math.min(line.bottom, edge.bottom) - Math.max(line.top, edge.top)
            return width > 2 && height > 2
          })
          if (covered) {
            const label = control.getAttribute("aria-label") ?? control.textContent?.trim().slice(0, 30)
            problems.push(`${name}: "${text.trim().slice(0, 40)}" sits under the control "${label}"`)
          }
        }
        const lines = new Set()
        let words = 0
        for (const match of text.matchAll(/\S+/g)) {
          range.setStart(node, match.index)
          range.setEnd(node, match.index + match[0].length)
          const rects = [...range.getClientRects()].filter((rect) => rect.width > 0)
          if (rects.length === 0) continue
          words += 1
          for (const rect of rects) lines.add(Math.round(rect.top))
          const tops = new Set(rects.map((rect) => Math.round(rect.top)))
          if (tops.size < 2) continue
          let cut = ""
          for (let end = match.index + 1; end < match.index + match[0].length; end++) {
            range.setEnd(node, end)
            const last = [...range.getClientRects()].at(-1)
            if (last && Math.round(last.top) !== Math.round(rects[0].top)) {
              cut = text.slice(match.index, end - 1)
              break
            }
          }
          if (!breakAfter.test(cut)) problems.push(`${name}: "${match[0]}" breaks mid-word`)
        }
        if (words >= 3 && lines.size >= 3 && words / lines.size < 2)
          problems.push(`${name}: "${text.trim().slice(0, 60)}" wraps into ${lines.size} lines of ${words} words`)
      }
    }
    return problems
  })
}

async function loadTiles(page) {
  const tiles = page.locator('[role="tabpanel"]:not([hidden]) [data-slot="gallery-tile"]')
  const count = await tiles.count()
  for (let index = 0; index < count; index++) {
    await tiles.nth(index).scrollIntoViewIfNeeded()
    await tiles.nth(index).locator('[data-slot="scroll-area-viewport"]').first().waitFor({ timeout: 20_000 })
  }
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll('[role="tabpanel"]:not([hidden]) [data-slot="gallery-tile"] img')].every(
        (img) => img.complete,
      ),
    undefined,
    { timeout: 10_000 },
  )
  await page.evaluate(async () => {
    await document.fonts.ready
    await new Promise((done) => {
      requestAnimationFrame(() => {
        for (const animation of document.getAnimations()) {
          if (animation instanceof CSSTransition) animation.finish()
        }
        requestAnimationFrame(() => done())
      })
    })
  })
  return count
}

async function checkGallery(browser, origin, failures) {
  for (const viewport of viewports) {
    for (const colorScheme of schemes) {
      const { page, context, errors } = await openPage(browser, origin, { ...viewport, colorScheme })
      const list = page.getByRole("tablist", { name: "Component categories" })
      const tabs = list.getByRole("tab")
      const labels = await tabs.allTextContents()
      if (labels.length === 0) failures.push(`gallery ${viewport.width}px ${colorScheme}: no categories`)
      for (const label of labels) {
        await list.getByRole("tab", { name: label, exact: true }).click()
        const count = await loadTiles(page)
        const problems = await tileProblems(page)
        const scope = `gallery ${label} ${viewport.width}px ${colorScheme}`
        for (const problem of problems) failures.push(`${scope}: ${problem}`)
        console.log(`${scope}: ${count} tiles, ${problems.length} problems`)
      }
      for (const error of errors) failures.push(`gallery ${viewport.width}px ${colorScheme}: console ${error}`)
      await context.close()
    }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const failures = []
  await withSite(({ browser, origin }) => checkGallery(browser, origin, failures))
  if (failures.length > 0) {
    console.error(`\n${failures.length} problems:\n${failures.join("\n")}`)
    process.exit(1)
  }
  console.log("Gallery check passed.")
}

export { checkGallery }
