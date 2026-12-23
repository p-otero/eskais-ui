import { pageLocale } from "@/lib/locale"
import { stringOf } from "@/lib/narrow"
import { sameValue, type Reading } from "@/lib/page-step"
import { itemsOf, type PageComponent } from "@/lib/page-step-agent"
import { same } from "@/lib/page-step-text"

const stateKeys = ["value", "checked", "pressed", "selected"] as const

const mostOptions = 40

/** What UI SDK shows in place of a password, a card number, a one-time code or anything in `data-agent-secret`. */
const redacted = "[redacted]"

function keyOf(component: PageComponent) {
  return stateKeys.find((key) => key in component)
}

function isPlainDate(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
}

function numberWords(value: number) {
  return new Intl.NumberFormat(pageLocale(), { maximumFractionDigits: 20, useGrouping: false }).format(value)
}

function dateWords(value: string) {
  const day = new Date(value)
  if (Number.isNaN(day.getTime())) return value
  return new Intl.DateTimeFormat(pageLocale(), { dateStyle: "medium", timeZone: "UTC" }).format(day)
}

/** How a control's value reads for a person: the choice's label, a date or a number in the page's language. */
function wordsFor(component: PageComponent | undefined, value: unknown): string {
  if (value === null || value === undefined) return ""
  if (Array.isArray(value)) return value.map((each) => wordsFor(component, each)).join(", ")
  const item = itemsOf(component).find((each) => sameValue(each.value, value))
  if (typeof item?.label === "string") return item.label
  if (isPlainDate(value)) return dateWords(value)
  if (typeof value === "number") return numberWords(value)
  return typeof value === "object" ? JSON.stringify(value) : stringOf(value)
}

/** What a short list offers, so a step's value can be changed away from the page. */
function optionsOf(component: PageComponent | undefined): Reading[] | undefined {
  const items = itemsOf(component)
  if (items.length === 0 || items.length > mostOptions) return undefined
  return items.map(({ value, label }) => ({ value, text: stringOf(label) }))
}

/** Whether two readings say the same. One taken through a button has only the words, not the value. */
function sameReading(a: Reading, b: Reading) {
  return a.value === undefined || b.value === undefined ? same(a.text, b.text) : sameValue(a.value, b.value)
}

/** The value as the control takes it now, for a field that turned from text into a number, or back, since. */
function fitting(value: unknown, now: unknown, component: PageComponent) {
  const takesNumber = typeof now === "number" || component.component === "number-input"
  if (takesNumber && typeof value === "string" && value.trim() !== "") {
    const number = Number(value)
    return Number.isNaN(number) ? value : number
  }
  return typeof value === "number" && typeof now === "string" ? String(value) : value
}

export { fitting, isPlainDate, keyOf, optionsOf, redacted, sameReading, stateKeys, wordsFor }
