import { withShowcaseE2E } from "./showcase-browser.mjs"

const failures = []

function check(label, ok, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${detail ? `: ${detail}` : ""}`)
  if (!ok) failures.push(label)
}

async function count(page) {
  return Number((await page.getByTestId("counter").textContent()).replace(/\D/g, ""))
}

async function focusedName(page) {
  return page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.textContent)
}

async function finishOpenAnimations(page) {
  await page.waitForFunction(() => document.querySelectorAll("[data-starting-style]").length === 0)
  await page.evaluate(async () => {
    await new Promise((done) => requestAnimationFrame(done))
    for (const animation of document.getAnimations()) animation.finish()
    await new Promise((done) => requestAnimationFrame(done))
  })
}

async function waitClosingDone(page) {
  await page.waitForFunction(() => document.querySelectorAll("[data-ending-style]").length === 0, undefined, {
    timeout: 5000,
  })
}

async function pressWhileClosing(page, { open, name, close }) {
  await page.getByRole("button", { name: open }).click()
  const overlay = page.getByRole("dialog", { name }).or(page.getByRole("alertdialog", { name }))
  await overlay.waitFor()
  await finishOpenAnimations(page)
  const before = await count(page)
  const box = await page.getByTestId("counter").boundingBox()
  await close()
  await page.mouse.click(box.x + box.width / 2, box.y + box.height - 6)
  const closing = await page.evaluate(() =>
    [...document.querySelectorAll("[data-ending-style]")].map(
      (part) => `${part.dataset.slot}=${getComputedStyle(part).pointerEvents}`,
    ),
  )
  await waitClosingDone(page)
  const after = await count(page)
  check(
    `${name}: closing parts let presses through`,
    closing.length > 0 && closing.every((value) => value.endsWith("=none")),
    closing.join(" "),
  )
  check(`${name}: a press while it closes reaches the page`, after === before + 1, `count ${before} -> ${after}`)
}

const route = "/?harness=1&demo=overlay-check"

await withShowcaseE2E(
  async ({ e2e }) => {
    const flows = [
      {
        id: "press-while-closing:dialog-escape",
        route,
        run: ({ page }) =>
          pressWhileClosing(page, {
            open: "Open dialog",
            name: "Plain dialog",
            close: () => page.keyboard.press("Escape"),
          }),
      },
      {
        id: "press-while-closing:dialog-button",
        route,
        run: ({ page }) =>
          pressWhileClosing(page, {
            open: "Open dialog",
            name: "Plain dialog",
            close: () => page.getByRole("button", { name: "Close dialog" }).click(),
          }),
      },
      {
        id: "press-while-closing:confirm",
        route,
        run: ({ page }) =>
          pressWhileClosing(page, {
            open: "Open confirm",
            name: "Archive project?",
            close: () => page.keyboard.press("Escape"),
          }),
      },
      {
        id: "press-while-closing:drawer",
        route,
        run: ({ page }) =>
          pressWhileClosing(page, {
            open: "Open drawer",
            name: "Plain drawer",
            close: () => page.keyboard.press("Escape"),
          }),
      },
      {
        id: "unmounting-dialog",
        route,
        async run({ page }) {
          await page.getByRole("button", { name: "Open unmounting dialog" }).click()
          const dialog = page.getByRole("dialog", { name: "Unmounting dialog" })
          await dialog.waitFor()
          await page.getByRole("button", { name: "Done" }).click()
          await dialog.waitFor({ state: "detached" })
          const unmounted = await focusedName(page)
          check("a dialog unmounted while open returns focus", unmounted === "Open unmounting dialog", unmounted)
        },
      },
      ...[
        { kind: "dialog", first: "Name" },
        { kind: "drawer", first: "Name" },
        { kind: "confirm", first: "Keep" },
      ].map(({ kind, first }) => ({
        id: `autofocus:${kind}`,
        route,
        async run({ page }) {
          const name = `Autofocus ${kind}`
          const opener = `Open autofocus ${kind}`
          await page.getByRole("button", { name: opener }).click()
          const overlay = page.getByRole("dialog", { name }).or(page.getByRole("alertdialog", { name }))
          await overlay.waitFor()
          await finishOpenAnimations(page)
          const autofocused = await focusedName(page)
          check(`${name}: opens with focus on ${first}`, autofocused === first, autofocused)
          await page.keyboard.press("Escape")
          await overlay.waitFor({ state: "detached" })
          const returned = await focusedName(page)
          check(`${name}: closing after autoFocus returns focus to the opener`, returned === opener, returned)
        },
      })),
      ...["", " by controller"].flatMap((suffix) => {
        const tag = suffix || "by trigger"
        const getLocators = (page) => ({
          opener: page.getByRole("button", { name: `Open handoff dialog${suffix}`, exact: true }),
          handoff: page.getByRole("dialog", { name: `Handoff dialog${suffix}`, exact: true }),
          thirdParty: page.getByRole("dialog", { name: "Third-party modal" }),
          closedBy: page.getByTestId(`third-party-closed${suffix.replaceAll(" ", "-")}`),
          named: (name) => page.getByRole("button", { name: `${name}${suffix}`, exact: true }),
        })

        return [
          {
            id: `handoff-second:${tag}`,
            route,
            async run({ page }) {
              const { opener, handoff, named } = getLocators(page)
              await opener.click()
              await handoff.waitFor()
              await finishOpenAnimations(page)
              await named("Continue in a dialog").click()
              await page.getByRole("dialog", { name: `Second dialog${suffix}`, exact: true }).waitFor()
              await handoff.waitFor({ state: "detached" })
              const inSecond = await focusedName(page)
              check(
                `${tag}: a dialog opened while another closes keeps focus once that one has closed`,
                inSecond === `Second field${suffix}`,
                inSecond,
              )
            },
          },
          ...[
            {
              key: "close-button",
              label: "a third-party modal opened from its close button",
              open: (named) => named("Continue in a third-party modal").click(),
            },
            {
              key: "escape-300ms",
              label: "a third-party modal opened 300ms into a close by Escape",
              open: async (named, page) => {
                await named("Then open a third-party modal").click()
                await page.keyboard.press("Escape")
              },
            },
            {
              key: "outside-300ms",
              label: "a third-party modal opened 300ms into a close by an outside press",
              open: async (named, page) => {
                await named("Then open a third-party modal").click()
                await page.mouse.click(10, 10)
              },
            },
          ].map((way) => ({
            id: `handoff-third-party:${tag}:${way.key}`,
            route,
            async run({ page }) {
              const { opener, handoff, thirdParty, closedBy, named } = getLocators(page)
              await opener.click()
              await handoff.waitFor()
              await finishOpenAnimations(page)
              await way.open(named, page)
              await handoff.waitFor({ state: "detached" })
              await thirdParty.waitFor({ timeout: 2500 }).catch(() => undefined)
              const open = await thirdParty.count()
              const on = await focusedName(page)
              check(
                `${tag}: ${way.label} keeps focus and stays open`,
                open === 1 && on === "Coupon",
                `open ${open}, closed by "${await closedBy.textContent()}", focus on ${on}`,
              )
            },
          })),
        ]
      }),
    ]

    await e2e.assertFlows(flows)
  },
  {
    route,
    lanes: 6,
    // Spec: this check deliberately stretches closing transitions to 1.5s to click through `[data-ending-style]`.
    freezeFlowAnimations: false,
    async setup(page) {
      await page.getByTestId("counter").waitFor()
      await page.addStyleTag({
        content: "[data-slot$=-backdrop], [data-slot$=dialog-content] { transition-duration: 1.5s !important }",
      })
    },
  },
)

if (failures.length > 0) {
  console.error(`\n${failures.length} overlay check(s) failed`)
  process.exit(1)
}
