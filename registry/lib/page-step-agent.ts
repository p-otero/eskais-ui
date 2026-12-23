import { createAgent } from "@ui-sdk/react/agent"
import { elementOf } from "@ui-sdk/react/observe"

import { isElementOf, isRecord } from "@/lib/narrow"
import { isOffLimits } from "@/lib/page-step-dom"

/**
 * The entries UI SDK's snapshot can end with: `more` says how many components a long page left out, `closed` names
 * the closed tabs and sections.
 */
export const SnapshotTail = { more: "more", closed: "closed" } as const
export type SnapshotTail = (typeof SnapshotTail)[keyof typeof SnapshotTail]

/** Asks a person whether to go ahead with what a step does, in the app's own sentence. */
type Confirm = (what: string, signal: AbortSignal) => Promise<boolean>

type PageAgent = ReturnType<typeof createAgent>
type PageComponent = ReturnType<PageAgent["snapshot"]>[number]

/** Finds the page's controls by their words and kind. */
type Lookup = (text: string, kind?: string) => Promise<PageComponent[]>

type CallResult = { declined: boolean; error: string | undefined }

const asked: { confirm: Confirm | null } = { confirm: null }
let shared: PageAgent | undefined
let turn: Promise<unknown> = Promise.resolve()

/** The agent every assistant of the page works through, made on first use since it needs a browser. */
function pageAgent(): PageAgent {
  shared ??= createAgent({
    allow: (step, { signal }) => (step.confirm === undefined ? true : (asked.confirm?.(step.confirm, signal) ?? false)),
  })
  return shared
}

function elementFor(component: PageComponent) {
  const element = elementOf(component.ref)
  return isElementOf(element, "HTMLElement") ? element : undefined
}

async function callNow(ref: string, action: string, args: unknown[], confirm: Confirm, signal?: AbortSignal) {
  const answer = { declined: false }
  asked.confirm = async (what, stop) => {
    const yes = await confirm(what, stop)
    answer.declined = !yes
    return yes
  }
  try {
    const result = await pageAgent().act({ steps: [{ ref, action, args }] }, signal ? { signal } : {})
    return { declined: answer.declined, error: answer.declined ? undefined : result.error?.message }
  } finally {
    asked.confirm = null
  }
}

/**
 * Calls one action of a component. What the app marked with `data-agent-confirm` runs only with a person's answer.
 * Calls wait for each other, so two assistants on a page never answer each other's questions.
 */
function callComponent(
  ref: string,
  action: string,
  args: unknown[],
  { confirm, signal }: { confirm: Confirm; signal?: AbortSignal | undefined },
): Promise<CallResult> {
  const run = () => callNow(ref, action, args, confirm, signal)
  const call = turn.then(run, run)
  turn = call
  return call
}

async function ask(question: { text?: string; kind?: string }) {
  const result = await pageAgent().query(question)
  return Array.isArray(result) ? result.filter((component) => component.offPage !== true) : []
}

const lookUp: Lookup = (text, kind) => ask({ text, ...(kind === undefined ? {} : { kind }) })

function isWhole(components: PageComponent[]) {
  return components.every(({ component }) => component !== SnapshotTail.more)
}

/**
 * Looks for many controls at once. UI SDK reads the whole page for every question, so this asks once per kind and
 * answers from that, except where the list came cut at its hundred.
 */
function createLookup(): Lookup {
  const kinds = new Map<string, Promise<PageComponent[]>>()
  const listOf = (kind: string | undefined) => {
    const key = kind ?? ""
    const known = kinds.get(key) ?? (kind === undefined ? Promise.resolve(pageAgent().snapshot()) : ask({ kind }))
    kinds.set(key, known)
    return known
  }
  return async (text, kind) => {
    const components = await listOf(kind)
    return isWhole(components) ? components : lookUp(text, kind)
  }
}

/** The component whose element is this one, read from the page now. */
function componentOf(ref: string): PageComponent | undefined {
  return pageAgent()
    .snapshot()
    .find((component) => component.ref === ref)
}

function openComponent(kind: string): PageComponent | undefined {
  return pageAgent()
    .snapshot()
    .find((component) => {
      const element = component.component === kind && component.open === true ? elementFor(component) : undefined
      return element !== undefined && !isOffLimits(element)
    })
}

/** Whether an element belongs to a component of some kinds, by the ancestors it had when it was pressed. */
function isPartOf(ancestors: readonly Element[], kinds: readonly string[]) {
  return pageAgent()
    .snapshot()
    .some((component) => {
      const element = kinds.includes(component.component) ? elementFor(component) : undefined
      return element !== undefined && ancestors.includes(element)
    })
}

function itemsOf(component: PageComponent | undefined) {
  const items: unknown = component?.items
  return Array.isArray(items) ? items.filter(isRecord) : []
}

export { callComponent, componentOf, createLookup, elementFor, isPartOf, itemsOf, lookUp, openComponent, pageAgent }
export type { Confirm, Lookup, PageComponent }
