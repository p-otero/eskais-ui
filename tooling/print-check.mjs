/* oxlint-disable no-await-in-loop -- each appearance is set, printed and measured on one page in turn */
import { withShowcaseDemo } from "./showcase-browser.mjs"

const failures = []
const shots = process.argv.find((arg) => arg.startsWith("--shots="))?.slice("--shots=".length)

function check(label, ok, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${detail ? `: ${detail}` : ""}`)
  if (!ok) failures.push(label)
}

const chrome = [
  "sidebar",
  "shell-sidebar",
  "topbar",
  "floating",
  "toast-region",
  "skip-link",
  "scroll-area-scrollbar",
  "mobile-nav",
]

const appearances = [
  { name: "dark glass", className: "dark", theme: "glass" },
  { name: "dark liquid", className: "dark", theme: "liquid" },
  { name: "system dark", className: "", theme: undefined, colorScheme: "dark" },
]

// Spec: a page hears a media query change at its next rendering update, when the showcase's appearance controller
// writes its own choice back to <html>; changing <html> before that frame would be undone.
async function emulate(page, media) {
  await page.emulateMedia(media)
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
}

async function setAppearance(page, { className, theme }) {
  await page.evaluate(
    ([nextClass, nextTheme]) => {
      const root = document.documentElement
      root.classList.remove("dark", "light")
      root.removeAttribute("data-color-scheme")
      if (nextClass) root.classList.add(nextClass)
      if (nextTheme) root.dataset.theme = nextTheme
      else delete root.dataset.theme
    },
    [className, theme],
  )
}

function measurePrintedPage() {
  // oxlint-disable-next-line unicorn/consistent-function-scoping -- runs in the page, which can't see module scope
  const shown = (element) => element.checkVisibility() && element.getClientRects().length > 0
  // oxlint-disable-next-line unicorn/consistent-function-scoping -- runs in the page, which can't see module scope
  const channel = (value) => {
    const c = value / 255
    return c <= 0.040_45 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true })
  const luminance = (color) => {
    canvas.clearRect(0, 0, 1, 1)
    canvas.fillStyle = color
    canvas.fillRect(0, 0, 1, 1)
    const [r, g, b, a] = canvas.getImageData(0, 0, 1, 1).data
    if (a === 0) return 1
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
  }
  const clipped = []
  for (const element of document.querySelectorAll("[data-slot=shell-main] *, [data-slot=shell-main]")) {
    const style = getComputedStyle(element)
    if (!shown(element) || (style.overflowX === "visible" && style.overflowY === "visible")) continue
    if (element.scrollHeight - element.clientHeight > 1 && style.overflowY !== "visible") {
      clipped.push(
        `${element.dataset.slot ?? element.tagName.toLowerCase()} ${element.scrollHeight}>${element.clientHeight}`,
      )
    }
  }
  const card = document.querySelector("[data-testid=detail]")
  const cardStyle = getComputedStyle(card)
  const rows = document.querySelectorAll("[data-testid=table] tbody tr")
  const lastRow = rows[rows.length - 1]
  const head = document.querySelector("[data-testid=table] thead")
  const link = document.querySelector("[data-testid=detail] a[href^='http']")
  return {
    visible: Object.fromEntries(
      [...document.querySelectorAll("[data-slot]")]
        .filter((element) => shown(element))
        .map((element) => [element.dataset.slot, true]),
    ),
    printHidden: shown(document.querySelector("[data-testid=print-hidden]")),
    text: luminance(getComputedStyle(document.body).color),
    page: luminance(getComputedStyle(document.body).backgroundColor),
    card: luminance(cardStyle.backgroundColor),
    cardShadow: cardStyle.boxShadow,
    cardBackdrop: cardStyle.backdropFilter,
    muted: luminance(getComputedStyle(document.querySelector("[data-slot=card-description]")).color),
    clipped,
    rows: rows.length,
    lastRowShown: lastRow ? shown(lastRow) : false,
    eventsShown: shown([...document.querySelectorAll("[data-testid=events] li")].at(-1)),
    headDisplay: getComputedStyle(head).display,
    rowBreak: getComputedStyle(rows[0]).breakInside,
    cardBreak: cardStyle.breakInside,
    linkUrl: link ? getComputedStyle(link, "::after").content : "",
  }
}

await withShowcaseDemo(async (page) => {
  const origin = new URL(page.url()).origin
  await page.goto(`${origin}/?demo=print-check`)
  await page.getByRole("table").waitFor()
  await page.getByRole("button", { name: "Send invoice" }).click()
  await page.getByText("Invoice sent").waitFor()

  for (const appearance of appearances) {
    await emulate(page, { media: "screen", colorScheme: appearance.colorScheme ?? "light" })
    await setAppearance(page, appearance)
    const onScreen = await page.evaluate(measurePrintedPage)
    check(`${appearance.name}: the screen is dark before printing`, onScreen.page < 0.1, onScreen.page.toFixed(3))

    await page.emulateMedia({ media: "print", colorScheme: appearance.colorScheme ?? "light" })
    const printed = await page.evaluate(measurePrintedPage)
    const label = (text) => `${appearance.name}, print: ${text}`
    for (const slot of chrome) check(label(`${slot} is hidden`), !printed.visible[slot])
    check(label("data-print-hidden is hidden"), !printed.printHidden)
    check(label("the page is light"), printed.page > 0.9, printed.page.toFixed(3))
    check(label("the card is light"), printed.card > 0.9, printed.card.toFixed(3))
    check(label("text is dark"), printed.text < 0.05, printed.text.toFixed(3))
    check(label("muted text is dark"), printed.muted < 0.2, printed.muted.toFixed(3))
    check(label("the card has no shadow"), !/rgba?\((?![^)]*,\s*0\))/.test(printed.cardShadow), printed.cardShadow)
    check(label("the card has no backdrop"), printed.cardBackdrop === "none", printed.cardBackdrop)
    check(
      label("nothing in the main column clips its content"),
      printed.clipped.length === 0,
      printed.clipped.join(", "),
    )
    check(label("every table row prints"), printed.rows === 48 && printed.lastRowShown)
    check(label("the scroll area's last line prints"), printed.eventsShown)
    check(label("table headers repeat on every page"), printed.headDisplay === "table-header-group")
    check(
      label("rows and cards don't break across pages"),
      printed.rowBreak === "avoid" && printed.cardBreak === "avoid",
    )
    check(label("an external link shows its address"), printed.linkUrl.includes("example.com/invoices/1000"))
    if (shots && appearance === appearances[0]) {
      await page.screenshot({ path: `${shots}/print.png`, fullPage: true })
      await page.emulateMedia({ media: "screen" })
      await page.screenshot({ path: `${shots}/print-screen.png` })
    }
  }

  await emulate(page, { media: "screen", colorScheme: "light" })
  await setAppearance(page, { className: "dark", theme: "glass" })
  await page.getByRole("button", { name: "Open invoice" }).click()
  const dialog = page.getByRole("dialog", { name: "Invoice INV-1000" })
  await dialog.waitFor()
  await page.emulateMedia({ media: "print" })
  const printedDialog = await page.evaluate(() => {
    const element = document.querySelector("[aria-modal=true]")
    const lines = element.querySelectorAll("[data-testid=dialog-lines] li")
    const last = lines[lines.length - 1].getBoundingClientRect()
    let clippedBy = ""
    for (let ancestor = lines[0].parentElement; ancestor !== element.parentElement; ancestor = ancestor.parentElement) {
      const style = getComputedStyle(ancestor)
      if (style.overflowY !== "visible" && last.bottom > ancestor.getBoundingClientRect().bottom + 1) {
        clippedBy = ancestor.dataset.slot ?? ancestor.tagName
      }
    }
    if (last.bottom > document.documentElement.scrollHeight + 1) clippedBy = "the document"
    const box = element.getBoundingClientRect()
    return {
      position: getComputedStyle(element).position,
      top: box.top + scrollY,
      left: box.left + scrollX,
      table: document.querySelector("[data-testid=table]").checkVisibility(),
      backdrop: [...document.querySelectorAll("[data-slot=dialog-backdrop]")].some((node) => node.checkVisibility()),
      clippedBy,
    }
  })
  check(
    "print with a dialog open: the dialog starts at the top of the page",
    ["static", "absolute"].includes(printedDialog.position) && printedDialog.top <= 1 && printedDialog.left <= 1,
    `${printedDialog.position} at ${String(printedDialog.left)},${String(printedDialog.top)}`,
  )
  check("print with a dialog open: the page behind it is left out", !printedDialog.table)
  check("print with a dialog open: no backdrop", !printedDialog.backdrop)
  check("print with a dialog open: its content isn't clipped", printedDialog.clippedBy === "", printedDialog.clippedBy)
  if (shots) await page.screenshot({ path: `${shots}/print-dialog.png`, fullPage: true })
})

if (failures.length > 0) {
  console.error(`\n${String(failures.length)} print check(s) failed`)
  process.exit(1)
}
console.log("\nPrint check passed")
