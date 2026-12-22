import { isElementOf } from "@/lib/narrow"
import { same, tidy } from "@/lib/page-step-text"

/** On the root of an assistant's own interface, which its steps never touch and its recordings never hear. */
const assistantAttribute = "data-page-assistant"

const offLimitsSelector = `[data-agent-hidden], [${assistantAttribute}]`
const pressableSelector =
  "button, a[href], [role='button'], [role='link'], [role='menuitem'], [role='menuitemcheckbox'], [role='menuitemradio']"
const rowSelector = "tr, li, [role='row'], [role='listitem']"
const dialogSelector = "[role='dialog'], [role='alertdialog'], dialog"
const regionSelector = "form, fieldset, section, [role='form'], [role='region'], [role='tabpanel']"
const fieldSelector = "input, select, textarea, [role='combobox'], [role='switch'], [role='checkbox'], [role='slider']"
const closedTriggerSelector = "[role='tab'][aria-selected='false'], [aria-expanded='false']:not([aria-haspopup])"
const secretSelector = "[type='password'], [data-agent-secret], [data-agent-secret] *"
const longestName = 80

/** What an element says, without what it hides from assistive tech. */
function textOf(element: Element): string {
  const parts = Array.from(element.childNodes, (node) => {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? ""
    if (!isElementOf(node, "Element")) return ""
    if (node.getAttribute("aria-hidden") === "true" || node.matches("[hidden], svg, input, select, textarea")) return ""
    return ` ${textOf(node)} `
  })
  return tidy(parts.join(""))
}

/** The accessible name, for controls named by a label, `aria-label`, `aria-labelledby` or their own text. */
function nameOf(element: Element): string {
  const ids = element.getAttribute("aria-labelledby")?.split(/\s+/) ?? []
  const labelledBy = ids.flatMap((id) => {
    const label = id === "" ? null : element.ownerDocument.querySelector(`#${CSS.escape(id)}`)
    return label ? [label.textContent] : []
  })
  if (labelledBy.length > 0) return tidy(labelledBy.join(" ")).slice(0, longestName)
  const label = element.getAttribute("aria-label")
  if (label) return tidy(label).slice(0, longestName)
  if (isElementOf(element, "HTMLInputElement") && element.labels?.[0]) return textOf(element.labels[0])
  return (textOf(element) || tidy(element.getAttribute("title") ?? "")).slice(0, longestName)
}

function isShown(element: Element) {
  if (element.closest("[hidden], [aria-hidden='true']")) return false
  return typeof element.checkVisibility === "function" ? element.checkVisibility({ visibilityProperty: true }) : true
}

/** Whether it's out of bounds: an assistant's own interface, or what the app keeps from agents. */
function isOffLimits(element: Element) {
  return element.closest(offLimitsSelector) !== null
}

/** Whether an open dialog covers it. */
function isCovered(element: Element) {
  return element.closest("[inert]") !== null
}

function isWithinReach(element: Element) {
  return isShown(element) && !isOffLimits(element)
}

/** Whether what it holds must never be read or kept. */
function isPrivate(element: Element) {
  return element.matches(secretSelector)
}

function rowElementOf(element: Element) {
  const row = element.matches(rowSelector) ? element : element.closest(rowSelector)
  return row?.closest("thead, nav") ? null : row
}

/**
 * A row's title: its header cell, or the first cell that says something. Unlike the whole row's text, it doesn't change
 * when another of its cells does.
 */
function rowTitle(row: Element): string | undefined {
  const header = row.querySelector("th[scope='row'], [role='rowheader']")
  const cells = header ? [header] : [...row.children]
  return cells.map(textOf).find((text) => text !== "")
}

function rowOf(element: Element) {
  const row = rowElementOf(element)
  return row ? rowTitle(row) : undefined
}

function attributeName(element: Element) {
  return element.hasAttribute("aria-label") || element.hasAttribute("aria-labelledby") ? nameOf(element) : ""
}

/** The dialog around an element, or the nearest named form or region: what tells two "Price" fields apart. */
function scopeOf(element: Element): string | undefined {
  const parent = element.parentElement
  const dialog = parent?.closest(dialogSelector)
  if (dialog) return nameOf(dialog)
  const form = parent?.closest("form")
  const formName = form ? attributeName(form) : ""
  if (formName) return formName
  for (let region = parent?.closest(regionSelector); region; region = region.parentElement?.closest(regionSelector)) {
    const name = attributeName(region)
    if (name) return name
  }
  return undefined
}

/** Where a control is, with an empty word for "in none", so a saved step tells it from "not said". */
function placeOf(element: Element) {
  return { row: rowOf(element) ?? "", scope: scopeOf(element) ?? "" }
}

function openDialog(name: string) {
  return [...document.querySelectorAll(dialogSelector)].find((dialog) => isShown(dialog) && same(nameOf(dialog), name))
}

function isDialogOpen(name: string) {
  return openDialog(name) !== undefined
}

function isInDialog(element: Element) {
  return element.closest(dialogSelector) !== null
}

/** A row that opens its record on a press has no button, only a `tabindex` and the pointer's cursor. */
function pressableRow(element: Element) {
  const row = element.closest<HTMLElement>("tr[tabindex], li[tabindex], [role='row'][tabindex]")
  return row && getComputedStyle(row).cursor === "pointer" ? row : null
}

function shownPressables(isNamed: (name: string) => boolean) {
  return [...document.querySelectorAll<HTMLElement>(pressableSelector)].filter(
    (element) => isNamed(nameOf(element)) && isWithinReach(element),
  )
}

function shownRows() {
  return [...document.querySelectorAll<HTMLElement>("tbody tr, [role='row']")].filter(
    (row) => !row.closest("thead") && row.getAttribute("aria-hidden") !== "true" && isWithinReach(row),
  )
}

type PageRow = { name: string; selected: boolean }

/** The rows beside one, or every table's when it isn't here, with the ones the person has ticked. */
function rowsLike(title: string): PageRow[] {
  const rows = shownRows()
  const table = rows.find((row) => same(rowTitle(row), title))?.closest("table, [role='grid'], [role='table']")
  const named = new Map<string, boolean>()
  for (const row of rows) {
    const name = rowTitle(row)
    if (name === undefined || (table && !table.contains(row))) continue
    const ticked = row.querySelector("[role='checkbox'][aria-checked='true'], input[type='checkbox']:checked")
    named.set(name, named.get(name) === true || ticked !== null)
  }
  return Array.from(named, ([name, selected]) => ({ name, selected }))
}

/** The closed tab or section that holds a control: the one it says it's in, or the one whose hidden panel has it. */
function closedPlaceOf({ label, scope }: { label: string; scope?: string | undefined }) {
  const triggers = [...document.querySelectorAll<HTMLElement>(closedTriggerSelector)].filter(
    (trigger) => isWithinReach(trigger) && !isCovered(trigger),
  )
  const named = scope ? triggers.find((trigger) => same(nameOf(trigger), scope)) : undefined
  return (
    named ??
    triggers.find((trigger) => {
      const id = trigger.getAttribute("aria-controls")
      const panel = id ? document.querySelector(`#${CSS.escape(id)}`) : null
      const controls = panel?.querySelectorAll(`${pressableSelector}, ${fieldSelector}`) ?? []
      return [...controls].some((control) => same(nameOf(control), label) && !isOffLimits(control))
    })
  )
}

/** The screen's title, for a saved process to say where it starts. */
function pageTitle() {
  const heading = [...document.querySelectorAll("h1, h2")].find(isWithinReach)
  return heading ? textOf(heading) : document.title
}

/** What the fields around `scope` complain about, for a press that didn't go through. */
function shownErrors(scope: string | undefined) {
  const around = scope === undefined ? document : (openDialog(scope) ?? document)
  const errors = [...around.querySelectorAll("[data-slot='field-error'], [role='alert']")].filter(isWithinReach)
  return [...new Set(errors.map(textOf).filter((text) => text !== ""))]
}

/** What the page's toasts say, where an app tells that it took back a change that had looked saved. */
function shownToasts() {
  return [...document.querySelectorAll("[data-slot='toast']")]
    .filter(isShown)
    .map((toast) =>
      [...toast.querySelectorAll("[data-slot='toast-title'], [data-slot='toast-description']")].map(textOf).join(". "),
    )
}

export {
  assistantAttribute,
  closedPlaceOf,
  isCovered,
  isDialogOpen,
  isInDialog,
  isOffLimits,
  isPrivate,
  isShown,
  isWithinReach,
  nameOf,
  pageTitle,
  placeOf,
  pressableRow,
  pressableSelector,
  rowOf,
  rowsLike,
  rowTitle,
  scopeOf,
  shownErrors,
  shownPressables,
  shownRows,
  shownToasts,
  textOf,
}
export type { PageRow }
