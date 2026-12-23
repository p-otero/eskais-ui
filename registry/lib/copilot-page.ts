import { StepComponent, type Reading } from "@/lib/page-step"
import { confirmationOf, setterOf } from "@/lib/page-step-act"
import { elementFor, itemsOf, pageAgent, type PageComponent } from "@/lib/page-step-agent"
import {
  isCovered,
  isPrivate,
  isWithinReach,
  nameOf,
  pageTitle,
  placeOf,
  rowTitle,
  shownPressables,
  shownRows,
  textOf,
} from "@/lib/page-step-dom"
import { pagePath } from "@/lib/page-step-location"
import { isPlainDate, keyOf, optionsOf, wordsFor } from "@/lib/page-step-value"

/** What a control takes, so a model writes a value it can hold. */
const CopilotTakes = { text: "text", number: "number", date: "date", onOff: "onOff", choice: "choice" } as const
type CopilotTakes = (typeof CopilotTakes)[keyof typeof CopilotTakes]

/** A control that holds a value. */
type CopilotControl = {
  control: string
  kind: string
  row?: string | undefined
  in?: string | undefined
  takes: CopilotTakes
  value: unknown
  /** The words it shows for its value. */
  text: string
  /** What a short list offers. */
  options?: Reading[] | undefined
}

/** A button, a link or a menu. */
type CopilotPress = {
  control: string
  row?: string | undefined
  in?: string | undefined
  link?: boolean | undefined
  /** What it does that only a person may decide: the run asks them before it. */
  confirm?: string | undefined
  /** The items of a menu. */
  items?: string[] | undefined
}

/** A table row, with what each column says by its heading. */
type CopilotRow = { row: string; cells: Record<string, string> }

/** The page as a model sees it: what it can write, what it can press and the rows it shows. Nothing secret. */
type CopilotPage = {
  title: string
  path: string
  controls: CopilotControl[]
  presses: CopilotPress[]
  rows: CopilotRow[]
}

const mostRows = 100

/** What a control of some kind takes, by what it holds now and what it offers. */
function takesOf(kind: string, value: unknown, options: Reading[] | undefined): CopilotTakes {
  if (options) return CopilotTakes.choice
  if (typeof value === "boolean") return CopilotTakes.onOff
  if (typeof value === "number" || kind === "number-input") return CopilotTakes.number
  return kind === "date-picker" || isPlainDate(value) ? CopilotTakes.date : CopilotTakes.text
}

function where(element: Element) {
  const { row, scope } = placeOf(element)
  return { row: row || undefined, in: scope || undefined }
}

function isOpen(element: Element) {
  return isWithinReach(element) && !isCovered(element)
}

function controlOf(component: PageComponent): CopilotControl[] {
  const key = keyOf(component)
  const element = elementFor(component)
  if (key === undefined || !component.label || !element || !isOpen(element) || isPrivate(element)) return []
  if (!component.actions.includes(setterOf(component, key))) return []
  const value = component[key]
  const options = optionsOf(component)
  const { label, component: kind } = component
  return [
    {
      control: label,
      kind,
      ...where(element),
      takes: takesOf(kind, value, options),
      value,
      text: wordsFor(component, value),
      options,
    },
  ]
}

function pressOf(element: HTMLElement, menus: readonly PageComponent[]): CopilotPress[] {
  const control = nameOf(element)
  if (control === "" || isCovered(element)) return []
  const menu = menus.find((each) => elementFor(each)?.contains(element))
  const items = itemsOf(menu).flatMap(({ label }) => (typeof label === "string" ? [label] : []))
  return [
    {
      control,
      ...where(element),
      link: element.matches("a[href], [role='link']") || undefined,
      confirm: confirmationOf(element),
      items: items.length > 0 ? items : undefined,
    },
  ]
}

function rowOfTable(row: HTMLElement): CopilotRow[] {
  const title = rowTitle(row)
  if (title === undefined) return []
  const headings = Array.from(row.closest("table")?.querySelectorAll("thead th") ?? [], textOf)
  const cells = Array.from(row.children, (cell, index) => [headings[index] ?? "", textOf(cell)] as const)
  return [{ row: title, cells: Object.fromEntries(cells.filter(([heading, text]) => heading !== "" && text !== "")) }]
}

/** Reads the page for a model through the agent bridge: every control in reach, with its value and what it takes. */
function readCopilotPage(): CopilotPage {
  const components = pageAgent().snapshot()
  const menus = components.filter(({ component }) => component === StepComponent.menu)
  return {
    title: pageTitle(),
    path: pagePath(),
    controls: components.flatMap(controlOf),
    presses: shownPressables(() => true).flatMap((element) => pressOf(element, menus)),
    rows: shownRows().slice(0, mostRows).flatMap(rowOfTable),
  }
}

export { CopilotTakes, readCopilotPage, takesOf }
export type { CopilotControl, CopilotPage, CopilotPress, CopilotRow }
