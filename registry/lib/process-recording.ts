import {
  sameTarget,
  sameValue,
  StepComponent,
  StepKind,
  StepValueKind,
  type PageStep,
  type SetStep,
  type StepPage,
} from "@/lib/page-step"
import { onPageChange, until } from "@/lib/page-step-changes"
import { isDialogOpen } from "@/lib/page-step-dom"
import { currentPage, pagePath, samePage } from "@/lib/page-step-location"
import { same } from "@/lib/page-step-text"
import {
  watchPerson,
  type PersonDetection,
  type PersonEvent,
  type PressEvent,
  type SetEvent,
} from "@/lib/page-step-watch"
import { shortLabel } from "@/lib/page-step-words"

const closingTime = 4000

type StartingValues = Map<string, unknown>

function setStepOf({ target, key, now, secret, options, confirm }: SetEvent, page: StepPage): SetStep {
  const value = secret
    ? { kind: StepValueKind.variable, name: shortLabel(target), secret }
    : { kind: StepValueKind.fixed, ...now }
  return { id: crypto.randomUUID(), kind: StepKind.set, target, page, key, value, options, confirm }
}

function isOpenerOf(step: PageStep | undefined, { target }: SetStep) {
  return (
    step?.kind === StepKind.press &&
    step.target.component === StepComponent.button &&
    same(step.target.row, target.row) &&
    step.target.label.toLocaleLowerCase().startsWith(`${target.label.toLocaleLowerCase()} `)
  )
}

function withSet(steps: readonly PageStep[], event: SetEvent, page: StepPage, starts: StartingValues): PageStep[] {
  const next = setStepOf(event, page)
  const key = JSON.stringify([event.target, event.key])
  const lastPress = steps.findLastIndex(({ kind }) => kind === StepKind.press)
  const at = steps.findIndex(
    (step, index) =>
      index > lastPress && step.kind === StepKind.set && step.key === next.key && sameTarget(step.target, next.target),
  )
  const known = steps[at]
  if (!known) {
    starts.set(key, event.previous.value)
    return [...(isOpenerOf(steps.at(-1), next) ? steps.slice(0, -1) : steps), next]
  }
  const others = steps.filter((step) => step !== known)
  const isUnchanged = !event.secret && sameValue(starts.get(key), event.now.value)
  return isUnchanged ? others : [...others, { ...next, id: known.id }]
}

function startOfScope(steps: readonly PageStep[], at: number) {
  const scope = steps[at]?.target.scope
  return steps.findLastIndex((step, index) => index < at && step.target.scope !== scope) + 1
}

function openerBefore(steps: readonly PageStep[], from: number) {
  return steps[from - 1]?.kind === StepKind.press ? from - 1 : from
}

function withoutAbandoned(steps: readonly PageStep[], isGone: (scope: string | undefined) => boolean) {
  const last = steps.at(-1)
  const scope = last?.target.scope
  if (!last || !isGone(scope)) return steps
  const from = startOfScope(steps, steps.length - 1)
  const before = steps[from - 1]
  const wasAskedToLeave = before?.kind === StepKind.set && before.target.scope !== scope && isGone(before.target.scope)
  if (wasAskedToLeave) return steps.slice(0, openerBefore(steps, startOfScope(steps, from - 1)))
  return last.kind === StepKind.set ? steps.slice(0, openerBefore(steps, from)) : steps
}

/**
 * Turns what a person does into the few steps that matter: a field once with what it ended up saying, a list without
 * opening it, and nothing for a dialog they left without saving. It keeps no password, card or code, nor anything the
 * app marks with `data-agent-secret` or `data-agent-hidden`.
 */
function createRecording(detection?: PersonDetection) {
  const listeners = new Set<() => void>()
  const dialogs = new Set<string>()
  const closing = new Set<Promise<void>>()
  const starts: StartingValues = new Map()
  let steps: readonly PageStep[] = []
  let unwatch: (() => void) | null = null
  let page: StepPage | undefined

  const set = (next: readonly PageStep[]) => {
    if (next === steps) return
    steps = next
    for (const listener of listeners) listener()
  }

  // Perf: the title is read when the screen changes, not on every key typed.
  const pageNow = () => {
    if (!page || !samePage(page.path, pagePath())) page = currentPage()
    return page
  }

  const isGone = (scope: string | undefined) =>
    scope !== undefined && scope !== "" && dialogs.has(scope) && !isDialogOpen(scope)

  const noticeClosing = async (id: string, scope: string) => {
    const isOpen = await until(
      () => isDialogOpen(scope),
      (open) => !open,
      { timeout: closingTime },
    )
    if (!isOpen) set(steps.map((step) => (step.id === id ? { ...step, closes: true } : step)))
  }

  const hearPress = ({ target, item, confirm }: PressEvent) => {
    const id = crypto.randomUUID()
    starts.clear()
    set([...steps, { id, kind: StepKind.press, target, page: pageNow(), item, confirm }])
    const { scope } = target
    if (!scope || !dialogs.has(scope)) return
    const noticing = noticeClosing(id, scope).finally(() => closing.delete(noticing))
    closing.add(noticing)
  }

  const hear = (event: PersonEvent) => {
    const { scope } = event.target
    if (scope && isDialogOpen(scope)) dialogs.add(scope)
    if (event.kind === StepKind.set) set(withSet(steps, event, pageNow(), starts))
    else hearPress(event)
  }

  const end = () => {
    unwatch?.()
    unwatch = null
  }

  return {
    get: () => steps,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    start: () => {
      end()
      dialogs.clear()
      starts.clear()
      page = undefined
      set([])
      const unwatchPerson = watchPerson(hear, detection)
      const unwatchPage = onPageChange(() => {
        set(withoutAbandoned(steps, isGone))
      })
      unwatch = () => {
        unwatchPerson()
        unwatchPage()
      }
    },
    /** Ends it, and returns its steps once the last press has had time to close its dialog. */
    finish: async () => {
      end()
      await Promise.all(closing)
      set(withoutAbandoned(steps, isGone))
      return [...steps]
    },
    discard: () => {
      end()
      set([])
    },
  }
}

type Recording = ReturnType<typeof createRecording>

export { createRecording }
export type { Recording }
