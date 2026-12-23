import { withShowcaseE2E } from "./showcase-browser.mjs"

const failures = []
const cpuRate = Math.max(1, Number(process.env.CHECK_CPU_THROTTLE ?? 1))

function check(label, ok, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${detail ? `: ${detail}` : ""}`)
  if (!ok) failures.push(label)
}

// Spec: reads once a frame until the value holds, for at most three seconds of the page's own time.
async function eventually(harness, read, expected) {
  const until = Date.now() + 3000 * cpuRate
  let value = await read()
  while (JSON.stringify(value) !== JSON.stringify(expected) && Date.now() < until) {
    // oxlint-disable-next-line no-await-in-loop -- reads until it holds
    await harness.nextFrame()
    // oxlint-disable-next-line no-await-in-loop -- reads until it holds
    value = await read()
  }
  return value
}

async function checkValue(harness, label, read, expected) {
  const value = await eventually(harness, read, expected)
  const same = JSON.stringify(value) === JSON.stringify(expected)
  check(label, same, same ? "" : `${JSON.stringify(value)}, not ${JSON.stringify(expected)}`)
}

async function open(page, harness, query = "") {
  await page.goto(`${new URL(page.url()).origin}/?demo=node-canvas-check&${query}`)
  await page.locator("[data-slot=node-canvas-node]").first().waitFor()
  await harness.settleAnimations()
}

const graphOf = (page) => page.evaluate(() => JSON.parse(document.querySelector("[data-testid=graph]").textContent))
const positionOf = (page, id) => async () => (await graphOf(page)).nodes.find((node) => node.id === id)?.position
const edgeCount = (page) => async () => (await graphOf(page)).edges.length
const nodeOf = (page, id) => page.locator(`[data-slot=node-canvas-node][data-id="${id}"]`)
const portOf = (page, id, side) => nodeOf(page, id).locator(`[data-slot=node-canvas-port][data-side=${side}]`).first()
const zoomOf = (page) =>
  page.evaluate(() => {
    const match = /scale\(([\d.]+)\)/.exec(document.querySelector("[data-slot=node-canvas-world]").style.transform)
    return match ? Number(match[1]) : Number.NaN
  })
const transformOf = (page) =>
  page.evaluate(() => document.querySelector("[data-slot=node-canvas-world]").style.transform)
const commits = (page) => page.evaluate(() => globalThis.reactCommits)
const focusedId = (page) => page.evaluate(() => document.activeElement?.getAttribute("data-id") ?? "nothing")

const middleOf = async (locator) => {
  const box = await locator.boundingBox()
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, box }
}

async function emptySpot(page) {
  const box = await page.locator("[data-slot=node-canvas]").boundingBox()
  return { x: box.x + 40, y: box.y + 40 }
}

async function checkDrag({ page, harness }) {
  await open(page, harness)
  const zoom = await zoomOf(page)
  const start = await positionOf(page, "pack")()
  const from = await middleOf(nodeOf(page, "pack"))
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + 10, from.y + 4, { steps: 2 })
  const before = await commits(page)
  await page.mouse.move(from.x + 100 * zoom, from.y + 70 * zoom, { steps: 12 })
  const during = (await commits(page)) - before
  check("a drag renders nothing in React", during === 0, `${String(during)} commits`)
  const shadowed = await nodeOf(page, "pack").evaluate((el) => el.hasAttribute("data-dragging"))
  check("the dragged node is lifted", shadowed)
  await page.mouse.up()
  await checkValue(harness, "a drop lands on the 16px grid", positionOf(page, "pack"), {
    x: start.x + 96,
    y: start.y + 64,
  })
  const left = await nodeOf(page, "pack").evaluate((el) => [el.style.left, el.style.translate, el.dataset.dragging])
  check("nothing of the drag stays", left[1] === "" && left[2] === undefined, JSON.stringify(left))
  await page.getByRole("button", { name: "Undo" }).click()
  await checkValue(harness, "Undo puts it back", positionOf(page, "pack"), start)
}

async function checkConnect({ page, harness }) {
  await open(page, harness)
  const edges = await edgeCount(page)()
  const from = await middleOf(portOf(page, "backorder", "output"))
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  const to = await middleOf(portOf(page, "retry", "input"))
  await page.mouse.move(to.x, to.y, { steps: 10 })
  const marks = await page.evaluate(() => ({
    candidates: document.querySelectorAll("[data-connect=candidate]").length,
    target: document.querySelector("[data-connect=target]")?.closest("[data-id]")?.getAttribute("data-id"),
    draft: document.querySelector("[data-slot=node-canvas-draft]").getAttribute("d"),
  }))
  check("ports that can take the line are marked", marks.candidates >= 3, `${String(marks.candidates)} marked`)
  check("the port under the line is its target", marks.target === "retry", String(marks.target))
  check("the line follows the pointer", (marks.draft ?? "").startsWith("M"), marks.draft)
  await page.mouse.up()
  await checkValue(harness, "a drop on a port connects", edgeCount(page), edges + 1)
  const refused = await middleOf(portOf(page, "notify", "output"))
  await page.mouse.move(refused.x, refused.y)
  await page.mouse.down()
  const marked = await page.evaluate(() => document.querySelectorAll("[data-connect=candidate]").length)
  check("a port the app refuses takes no line", marked === 0, `${String(marked)} marked`)
  await page.mouse.up()
  check("and connects nothing", (await edgeCount(page)()) === edges + 1)
}

async function checkSelecting({ page, harness }) {
  await open(page, harness)
  await page.getByRole("button", { name: "Select: drag to select" }).click()
  const pack = (await nodeOf(page, "pack").boundingBox()) ?? { x: 0, y: 0 }
  const ship = (await nodeOf(page, "ship").boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 }
  await page.mouse.move(pack.x - 12, pack.y - 12)
  await page.mouse.down()
  await page.mouse.move(ship.x + ship.width + 12, ship.y + ship.height + 12, { steps: 10 })
  const drawn = await page.locator("[data-slot=node-canvas-lasso]").evaluate((el) => el.getBoundingClientRect().width)
  check("the rectangle shows while it's drawn", drawn > 100, `${String(drawn)}px`)
  await page.mouse.up()
  const chosen = () =>
    page.evaluate(() =>
      [...document.querySelectorAll("[data-slot=node-canvas-node][aria-selected=true]")].map((el) => el.dataset.id),
    )
  await checkValue(harness, "a rectangle selects what it touches", chosen, ["pack", "ship"])
  await page.keyboard.press("Escape")
  await checkValue(harness, "Escape clears the selection", chosen, [])
}

async function checkKeys({ page, harness }) {
  await open(page, harness)
  await page.keyboard.press("Tab")
  await checkValue(harness, "Tab reaches the first node", () => focusedId(page), "placed")
  await page.keyboard.press("ArrowRight")
  await checkValue(harness, "the right arrow goes to the nearest node", () => focusedId(page), "stock")
  await page.keyboard.press("]")
  await checkValue(harness, "] follows an edge out", () => focusedId(page), "pay")
  const start = await positionOf(page, "pay")()
  await page.keyboard.press("Alt+ArrowDown")
  await checkValue(harness, "Alt and an arrow move a node a step", positionOf(page, "pay"), {
    x: start.x,
    y: start.y + 16,
  })
  const edges = await edgeCount(page)()
  await page.keyboard.press("Enter")
  await page.keyboard.press("ArrowRight")
  const aimed = await page.evaluate(
    () => document.querySelector("[data-connect=target]")?.closest("[data-id]")?.dataset.id,
  )
  check("Enter starts a connection that an arrow aims", aimed !== undefined, String(aimed))
  await page.keyboard.press("Enter")
  await checkValue(harness, "and Enter makes it", edgeCount(page), edges + 1)
  await page.keyboard.press("Control+z")
  await checkValue(harness, "Ctrl+Z takes it back", edgeCount(page), edges)
  await page.keyboard.press("Space")
  await page.keyboard.press("Delete")
  await checkValue(harness, "Delete removes the selected node", async () => (await graphOf(page)).nodes.length, 7)
}

async function checkView({ page, harness }) {
  await open(page, harness)
  const spot = await emptySpot(page)
  const zoom = await zoomOf(page)
  await page.mouse.move(spot.x + 300, spot.y + 200)
  await page.mouse.wheel(0, -200)
  await harness.nextFrame()
  check("the wheel zooms toward the pointer", (await zoomOf(page)) > zoom, `${String(await zoomOf(page))}`)
  const before = await transformOf(page)
  const counted = await commits(page)
  await page.mouse.move(spot.x, spot.y)
  await page.mouse.down()
  await page.mouse.move(spot.x + 120, spot.y + 60, { steps: 10 })
  await page.mouse.up()
  check("a drag on empty canvas pans", (await transformOf(page)) !== before)
  const rendered = (await commits(page)) - counted
  check("panning renders nothing in React", rendered === 0, `${String(rendered)} commits`)
  await nodeOf(page, "placed").focus()
  await page.keyboard.press("Shift+Digit1")
  await harness.nextFrame()
  const inView = await page.evaluate(() => {
    const frame = document.querySelector("[data-slot=node-canvas]").getBoundingClientRect()
    return [...document.querySelectorAll("[data-slot=node-canvas-node]")].every((el) => {
      const box = el.getBoundingClientRect()
      return box.left >= frame.left && box.right <= frame.right && box.top >= frame.top && box.bottom <= frame.bottom
    })
  })
  check("Shift+1 fits every node in view", inView)
}

async function checkLargeGraph({ page, harness }) {
  await open(page, harness, "nodes=5000")
  const count = () => page.locator("[data-slot=node-canvas-node]").count()
  const first = await count()
  check("5,000 nodes render only those near the view", first > 20 && first < 400, `${String(first)} rendered`)
  const spot = await emptySpot(page)
  const box = await page.locator("[data-slot=node-canvas]").boundingBox()
  for (let drag = 0; drag < 4; drag += 1) {
    // oxlint-disable-next-line no-await-in-loop -- one pan after another
    await page.mouse.move(box.x + box.width - 60, box.y + box.height - 60)
    // oxlint-disable-next-line no-await-in-loop -- one pan after another
    await page.mouse.down()
    // oxlint-disable-next-line no-await-in-loop -- one pan after another
    await page.mouse.move(spot.x, spot.y, { steps: 6 })
    // oxlint-disable-next-line no-await-in-loop -- one pan after another
    await page.mouse.up()
  }
  const far = await eventually(
    harness,
    () =>
      page.evaluate(() => {
        const frame = document.querySelector("[data-slot=node-canvas]").getBoundingClientRect()
        const at = document.elementFromPoint(frame.left + frame.width / 2, frame.top + frame.height / 2)
        return at?.closest("[data-slot=node-canvas-node]") !== null || at?.closest("[data-slot=node-canvas]") !== null
      }),
    true,
  )
  check("the nodes a pan reaches render", far)
  const later = await count()
  check("and those it leaves go", later <= first * 4, `${String(later)} rendered, ${String(first)} at first`)
}

async function checkRightToLeft({ page, harness }) {
  await open(page, harness, "dir=rtl")
  const bar = await page.getByRole("toolbar", { name: "View" }).boundingBox()
  const frame = await page.locator("[data-slot=node-canvas]").boundingBox()
  check("right to left: the bar sits at the start's far side", bar.x < frame.x + frame.width / 2)
  const start = await positionOf(page, "ship")()
  const from = await middleOf(nodeOf(page, "ship"))
  const zoom = await zoomOf(page)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + 64 * zoom, from.y, { steps: 8 })
  await page.mouse.up()
  await checkValue(harness, "right to left: a drag moves as the pointer does", positionOf(page, "ship"), {
    x: start.x + 64,
    y: start.y,
  })
}

async function checkPreferences({ page, harness }) {
  await page.emulateMedia({ forcedColors: "active", reducedMotion: "reduce" })
  await open(page, harness)
  await page.keyboard.press("Tab")
  const node = nodeOf(page, "placed")
  const look = await node.evaluate((el) => {
    const { borderTopWidth, outlineStyle, outlineWidth } = getComputedStyle(el)
    return { border: Number.parseFloat(borderTopWidth), outlineStyle, outline: Number.parseFloat(outlineWidth) }
  })
  check("forced colours: a node keeps an edge", look.border >= 1, String(look.border))
  check("forced colours: focus is an outline", look.outlineStyle === "solid" && look.outline >= 2, JSON.stringify(look))
  await page.keyboard.press("Space")
  const selected = await node.evaluate((el) => getComputedStyle(el).outlineColor)
  check("forced colours: a selected node is outlined", selected !== "", selected)
  const edge = await page
    .locator("[data-slot=node-canvas-edge] path:not([data-edge-hit])")
    .first()
    .evaluate((el) => getComputedStyle(el).stroke)
  check("forced colours: edges keep a stroke", edge !== "none" && !edge.includes("0, 0, 0, 0"), edge)
  const spot = await emptySpot(page)
  await page.mouse.move(spot.x, spot.y)
  await page.mouse.down()
  await page.mouse.move(spot.x + 200, spot.y, { steps: 3 })
  await page.mouse.up()
  const thrown = await transformOf(page)
  await harness.nextFrame(5)
  check("reduced motion: a fling stops where it's let go", (await transformOf(page)) === thrown)
  await page.emulateMedia({ forcedColors: "none", reducedMotion: "no-preference" })
}

async function checkPhone({ page: phone, harness }) {
  await open(phone, harness)
  const cdp = await phone.context().newCDPSession(phone)
  const touch = (type, points) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: points.map(({ x, y }, id) => ({ x: Math.round(x), y: Math.round(y), id })),
    })
  const bar = await phone.getByRole("toolbar", { name: "View" }).boundingBox()
  const screen = phone.viewportSize().width
  check("phone: the bar fits the screen", bar.x >= 0 && bar.x + bar.width <= screen, `${String(bar.width)}px`)
  check(
    "phone: the minimap stays off",
    (await phone.locator("[data-slot=node-canvas-minimap]").count()) === 0 ||
      !(await phone.locator("[data-slot=node-canvas-minimap]").isVisible()),
  )
  const hit = await portOf(phone, "pay", "output").evaluate((el) => {
    const { width, height } = getComputedStyle(el, "::before")
    return Math.min(Number.parseFloat(width), Number.parseFloat(height))
  })
  check("phone: a port's hit area is 44px", hit >= 44, `${String(hit)}px`)
  const zoom = await zoomOf(phone)
  const frame = await phone.locator("[data-slot=node-canvas]").boundingBox()
  const middle = { x: frame.x + frame.width / 2, y: frame.y + frame.height / 3 }
  await touch("touchStart", [
    { x: middle.x - 40, y: middle.y },
    { x: middle.x + 40, y: middle.y },
  ])
  for (let step = 1; step <= 8; step += 1) {
    // oxlint-disable-next-line no-await-in-loop -- one finger move per frame
    await touch("touchMove", [
      { x: middle.x - 40 - step * 10, y: middle.y },
      { x: middle.x + 40 + step * 10, y: middle.y },
    ])
    // oxlint-disable-next-line no-await-in-loop -- one finger move per frame
    await harness.nextFrame()
  }
  await touch("touchEnd", [])
  check("phone: a pinch zooms", (await zoomOf(phone)) > zoom * 1.3, `${String(zoom)} to ${String(await zoomOf(phone))}`)
}

function countReactCommits() {
  globalThis.reactCommits = 0
  // oxlint-disable-next-line no-underscore-dangle -- the name React looks for
  globalThis.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true,
    renderers: new Map(),
    inject: () => 1,
    onCommitFiberRoot: () => {
      globalThis.reactCommits += 1
    },
    onCommitFiberUnmount: () => undefined,
    onPostCommitFiberRoot: () => undefined,
  }
}

await withShowcaseE2E(
  async ({ e2e }) => {
    await e2e.assertFlows([
      { id: "drag", run: checkDrag },
      { id: "connect", run: checkConnect },
      { id: "selecting", run: checkSelecting },
      { id: "keys", run: checkKeys },
      { id: "view", run: checkView },
      { id: "large-graph", run: checkLargeGraph },
      { id: "right-to-left", run: checkRightToLeft },
      { id: "preferences", run: checkPreferences },
      { id: "phone", profile: "phone", run: checkPhone },
    ])
  },
  {
    route: "/?demo=blank",
    requireHarness: false,
    freezeFlowAnimations: false,
    lanes: 4,
    viewport: { width: 1440, height: 900 },
    initScripts: [countReactCommits],
    profiles: {
      phone: {
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
        contextOptions: { hasTouch: true, isMobile: true },
      },
    },
  },
)

if (failures.length > 0) {
  console.error(`\n${String(failures.length)} node canvas checks failed`)
  process.exitCode = 1
}
