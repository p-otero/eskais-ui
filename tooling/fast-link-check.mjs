import { withShowcaseE2E } from "./showcase-browser.mjs"

const failures = []

function check(label, ok, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${detail ? `: ${detail}` : ""}`)
  if (!ok) failures.push(label)
}

async function pressAndHold(page, name, role = "link") {
  const link = page.getByTestId("fast-links").getByRole(role, { name })
  await link.scrollIntoViewIfNeeded()
  const box = await link.boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
}

async function openHome(page, origin) {
  await page.mouse.up().catch(() => {})
  const current = new URL(page.url())
  if (current.pathname !== "/" || current.search !== "" || current.hash !== "") {
    await page.goto(`${origin}/`)
  }
  await page.getByTestId("fast-links").waitFor()
}

await withShowcaseE2E(
  async ({ e2e, origin }) => {
    const navigatesOnDown = (name, search) => ({
      id: `down-${name}`,
      autoReset: false,
      async run({ page }) {
        await openHome(page, origin)
        await pressAndHold(page, name)
        const navigated = await page
          .waitForURL((url) => url.search === search, { timeout: 3000 })
          .then(() => true)
          .catch(() => false)
        await page.mouse.up().catch(() => {})
        check(`${name}: navigates on mouse down, before mouse up`, navigated, page.url())
      },
    })

    await e2e.assertFlows([
      navigatesOnDown("site demo", "?demo=site"),
      navigatesOnDown("Page demo", "?demo=page"),
      {
        id: "fast-false",
        autoReset: false,
        async run({ page }) {
          await openHome(page, origin)
          await pressAndHold(page, "shell demo (follows on release)")
          // oxlint-disable-next-line eskais/no-fixed-wait -- negative assertion: confirms fast={false} does not navigate while pressed
          await page.waitForTimeout(250)
          check("fast={false}: no navigation while the button is down", new URL(page.url()).search === "", page.url())
          await page.mouse.up()
          const released = await page
            .waitForURL((url) => url.search === "?demo=shell", { timeout: 3000 })
            .then(() => true)
            .catch(() => false)
          check("fast={false}: navigates on release", released, page.url())
        },
      },
      {
        id: "hash-and-anchor-and-touch",
        autoReset: false,
        async run({ page }) {
          await openHome(page, origin)
          await page.getByTestId("fast-links").getByRole("link", { name: "site demo" }).dispatchEvent("pointerdown", {
            pointerType: "touch",
            button: 0,
            isPrimary: true,
          })
          // oxlint-disable-next-line eskais/no-fixed-wait -- negative assertion: confirms touch pointerdown does not navigate before click
          await page.waitForTimeout(250)
          check("touch press: no navigation before the click", new URL(page.url()).search === "", page.url())

          await pressAndHold(page, "in-page anchor")
          // oxlint-disable-next-line eskais/no-fixed-wait -- negative assertion: confirms in-page anchor does not jump on mousedown
          await page.waitForTimeout(250)
          check("in-page anchor: no navigation while the button is down", new URL(page.url()).hash === "", page.url())
          await page.mouse.up()
          const jumped = await page
            .waitForURL((url) => url.hash === "#navigation", { timeout: 3000 })
            .then(() => true)
            .catch(() => false)
          check("in-page anchor: jumps natively on release", jumped, page.url())

          await page.evaluate(() => history.replaceState(null, "", "/"))
          await pressAndHold(page, "hash route")
          const routed = await page
            .waitForURL((url) => url.hash === "#/demo/hash-route", { timeout: 3000 })
            .then(() => true)
            .catch(() => false)
          await page.mouse.up().catch(() => {})
          check("hash route: sets location.hash on mouse down, before mouse up", routed, page.url())
        },
      },
    ])
  },
  { home: true, lanes: 4, route: "/?harness=1&demo=blank" },
)

if (failures.length > 0) {
  console.error(`\n${failures.length} fast link check(s) failed`)
  process.exit(1)
}
