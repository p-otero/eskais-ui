import type { Guide, GuideStep } from "@/lib/guide"
import { GuideDoer, nextStepOf, type GuideProgress } from "@/lib/guide-progress"
import { isElementOf } from "@/lib/narrow"
import {
  answersTo,
  isBlank,
  sameValue,
  StepComponent,
  StepKind,
  StepValueKind,
  type PageStep,
  type PressStep,
  type Reading,
  type SetStep,
  type StepPage,
} from "@/lib/page-step"
import { confirmationOf, OutcomeKind, ProblemKind, runStep, type StepProblem } from "@/lib/page-step-act"
import { onPageChange, until } from "@/lib/page-step-changes"
import { isDialogOpen, isOffLimits, shownErrors } from "@/lib/page-step-dom"
import { locate, Place, readingOf, type Located } from "@/lib/page-step-locate"
import { onNavigation, pagePath, samePage } from "@/lib/page-step-location"
import { sameReading } from "@/lib/page-step-value"
import { typedKinds, watchPerson, type PersonDetection, type PersonEvent, type SetEvent } from "@/lib/page-step-watch"

/**
 * What the guide remarks on: `aside`, something that isn't in it; `different`, the right control with another value;
 * `closed`, the step's dialog closed before it was saved.
 */
const NoticeKind = {
  aside: "aside",
  different: "different",
  closed: "closed",
  notSaved: "notSaved",
  problem: "problem",
} as const

/** What the guide says about something that isn't the step it's on. It never blocks, and goes with the next right move. */
type GuideNotice =
  | { kind: typeof NoticeKind.aside; event: PersonEvent }
  | { kind: typeof NoticeKind.different; now: Reading; meant: Reading }
  | { kind: typeof NoticeKind.closed; scope: string }
  | { kind: typeof NoticeKind.notSaved; errors: string[] }
  | { kind: typeof NoticeKind.problem; problem: StepProblem }

type GuideState = {
  at: number
  done: GuideProgress
  located: Located
  /** The step's screen, while the person is on another. */
  elsewhere: StepPage | undefined
  /** What the app says only a person may do, for a step it marks. */
  yours: string | undefined
  notice: GuideNotice | null
  isWorking: boolean
  isFinished: boolean
}

type GuideSessionOptions = {
  guide: Guide
  progress: GuideProgress
  onProgress: (progress: GuideProgress) => void
  detection?: PersonDetection | undefined
}

const typingPause = 1100
const lostAfter = 900
const closingTime = 2500

const unseen: Located = { place: Place.missing }
const secretReading: Reading = { value: undefined, text: "•" }

function isEmpty({ value, text }: Reading) {
  return value === undefined ? text === "" : isBlank(value) || value === false
}

function suits(step: SetStep, now: Reading) {
  return step.value.kind === StepValueKind.fixed ? sameReading(now, step.value) : !isEmpty(now)
}

function isHere({ place }: Located) {
  return place === Place.found || place === Place.behind
}

function openerOf(steps: readonly GuideStep[], at: number) {
  const scope = steps[at]?.step.target.scope
  if (!scope) return -1
  const first = steps.findIndex(({ step }) => step.target.scope === scope)
  return steps[first - 1]?.step.kind === StepKind.press ? first - 1 : -1
}

function leadsTo(steps: readonly GuideStep[], at: number) {
  const step = steps[at]?.step
  const next = steps[at + 1]?.step
  const scope = next?.target.scope
  const opens = Boolean(scope) && scope !== step?.target.scope && isDialogOpen(scope ?? "")
  if (opens || step?.target.component !== StepComponent.link || !step.page || !next?.page) return opens
  return !samePage(step.page.path, next.page.path) && samePage(next.page.path, pagePath())
}

/**
 * Follows a person through a guide: it moves on when they do the step, whichever way and in whatever order, and goes
 * back to the door when they close the dialog a step is in.
 */
function createGuideSession({ guide, progress, onProgress, detection }: GuideSessionOptions) {
  const { steps } = guide
  const listeners = new Set<() => void>()
  const first = nextStepOf(guide, progress)
  let state: GuideState = {
    at: Math.max(first, 0),
    done: progress,
    located: unseen,
    elsewhere: undefined,
    yours: undefined,
    notice: null,
    isWorking: false,
    isFinished: first === -1,
  }
  let hasEntered = false
  let missingSince = 0
  let typing: ReturnType<typeof setTimeout> | undefined
  let searching: ReturnType<typeof setTimeout> | undefined
  let stopWatching: (() => void) | null = null

  const set = (next: Partial<GuideState>) => {
    state = { ...state, ...next }
    for (const listener of listeners) listener()
  }

  const current = (): PageStep | undefined => {
    const step = steps[state.at]?.step
    return step && state.located.place === Place.moved ? { ...step, target: state.located.target } : step
  }
  const idNow = () => steps[state.at]?.step.id

  const keep = (done: GuideProgress) => {
    onProgress(done)
    return done
  }

  const go = (done: GuideProgress, notice: GuideNotice | null = null) => {
    clearTimeout(typing)
    const at = nextStepOf(guide, done)
    hasEntered = false
    missingSince = 0
    set({
      done: keep(done),
      at: Math.max(at, 0),
      isFinished: at === -1,
      notice,
      located: unseen,
      elsewhere: undefined,
      yours: undefined,
      isWorking: false,
    })
    void look()
  }

  const finish = (id: string, by: GuideDoer) => {
    if (state.done[id] === undefined) go({ ...state.done, [id]: by })
  }

  const isAlreadyDone = (step: PageStep, located: Located) => {
    if (step.kind === StepKind.press) return leadsTo(steps, state.at)
    const now = readingOf(located)
    return steps[state.at]?.isAnew !== true && now !== undefined && suits(step, now)
  }

  const backToTheDoor = () => {
    const door = steps[openerOf(steps, state.at)]?.step
    const scope = steps[state.at]?.step.target.scope
    if (!door || !scope || state.done[door.id] === undefined) return
    const inside = steps.filter(({ step }) => step.target.scope === scope).map(({ step }) => step.id)
    const lost = new Set([door.id, ...inside])
    go(Object.fromEntries(Object.entries(state.done).filter(([id]) => !lost.has(id))), {
      kind: NoticeKind.closed,
      scope,
    })
  }

  const find = async (step: PageStep): Promise<Located> => {
    const located = await locate(step.target)
    const isWaiting = openerOf(steps, state.at) !== -1 && !isDialogOpen(step.target.scope ?? "")
    return located.place === Place.moved && isWaiting ? unseen : located
  }

  const waitForIt = (step: PageStep) => {
    const { page } = step
    if (page && !samePage(page.path, pagePath())) {
      set({ elsewhere: page })
      return
    }
    missingSince ||= performance.now()
    if (performance.now() - missingSince > lostAfter) backToTheDoor()
    else {
      clearTimeout(searching)
      searching = setTimeout(() => void look(), lostAfter / 3)
    }
  }

  const look = async () => {
    const step = steps[state.at]?.step
    if (!step || state.isFinished || state.isWorking) return
    const located = await find(step)
    if (step.id !== idNow() || stopWatching === null) return
    if (!hasEntered && (isHere(located) || step.kind === StepKind.press)) {
      hasEntered = isHere(located)
      if (isAlreadyDone(step, located)) {
        finish(step.id, GuideDoer.already)
        return
      }
    }
    const isPressable = step.kind === StepKind.press && "element" in located && located.place !== Place.hidden
    const yours = step.confirm ?? (isPressable ? confirmationOf(located.element) : undefined)
    set({ located, yours, elsewhere: undefined })
    if (located.place === Place.missing) waitForIt(step)
    else missingSince = 0
  }

  const settle = (step: SetStep, now: Reading) => {
    if (suits(step, now)) finish(step.id, GuideDoer.person)
    else if (step.value.kind === StepValueKind.fixed) {
      set({ notice: { kind: NoticeKind.different, now, meant: step.value } })
    }
  }

  const hearSet = (step: SetStep, event: SetEvent) => {
    clearTimeout(typing)
    const now = event.secret ? secretReading : event.now
    if (!typedKinds.includes(event.target.component)) {
      settle(step, now)
      return
    }
    set({ notice: null })
    typing = setTimeout(() => {
      settle(step, now)
    }, typingPause)
  }

  const hearPress = async (step: PressStep) => {
    const { scope } = step.target
    const isOpen =
      step.closes === true &&
      Boolean(scope) &&
      (await until(
        () => isDialogOpen(scope ?? ""),
        (open) => !open,
        { timeout: closingTime },
      ))
    if (isOpen) set({ notice: { kind: NoticeKind.notSaved, errors: shownErrors(scope) } })
    else finish(step.id, GuideDoer.person)
  }

  const hearAnotherStep = (event: PersonEvent) => {
    const index = steps.findIndex(({ step }) => step.kind === event.kind && answersTo(event.target, step.target))
    const step = steps[index]?.step
    if (!step) {
      set({ notice: { kind: NoticeKind.aside, event } })
      return
    }
    if (index <= state.at || step.kind !== StepKind.set || event.kind !== StepKind.set) return
    if (suits(step, event.secret ? secretReading : event.now)) {
      set({ done: keep({ ...state.done, [step.id]: GuideDoer.person }) })
    }
  }

  const hear = (event: PersonEvent) => {
    const step = current()
    if (!step || state.isFinished || state.isWorking) return
    if (step.kind !== event.kind || !answersTo(event.target, step.target)) hearAnotherStep(event)
    else if (step.kind === StepKind.set && event.kind === StepKind.set) hearSet(step, event)
    else if (step.kind === StepKind.press && event.kind === StepKind.press && sameValue(step.item, event.item)) {
      void hearPress(step)
    }
  }

  const doStep = async (value?: Reading) => {
    const step = current()
    if (!step || state.isWorking || state.isFinished) return
    clearTimeout(typing)
    set({ isWorking: true, notice: null })
    const isAsked = step.kind === StepKind.set && step.value.kind === StepValueKind.variable
    const given = isAsked
      ? (value ?? (step.value.kind === StepValueKind.variable ? step.value.example : undefined))
      : undefined
    const ready = isAsked && given ? { ...step, value: { kind: StepValueKind.fixed, ...given } } : step
    let yours: string | undefined
    const outcome = await runStep(ready, {
      confirm: (what) => {
        yours = what
        return Promise.resolve(false)
      },
    })
    set({ isWorking: false })
    if (step.id !== idNow()) return
    if (outcome.kind === OutcomeKind.done || outcome.kind === OutcomeKind.already) finish(step.id, GuideDoer.guide)
    else if (outcome.kind === OutcomeKind.declined) set({ yours })
    else if (outcome.problem.kind === ProblemKind.stillOpen) {
      set({ notice: { kind: NoticeKind.notSaved, errors: outcome.problem.errors } })
    } else set({ notice: { kind: NoticeKind.problem, problem: outcome.problem } })
  }

  const leaveField = ({ target }: FocusEvent) => {
    const step = current()
    if (!isElementOf(target, "Element") || isOffLimits(target) || step?.kind !== StepKind.set) return
    const { located } = state
    if (typing === undefined || !("element" in located) || !located.element.contains(target)) return
    void locate(step.target).then((found) => {
      const now = readingOf(found)
      if (step.id === idNow() && now && suits(step, now)) finish(step.id, GuideDoer.person)
    })
  }

  const lookAgain = () => {
    void look()
  }

  return {
    get: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    /** Starts following the person, until the returned function runs. */
    follow: () => {
      const unwatch = watchPerson(hear, detection)
      const unsubscribe = onPageChange(lookAgain)
      const unlisten = onNavigation(lookAgain)
      document.addEventListener("focusout", leaveField, true)
      stopWatching = () => {
        unwatch()
        unsubscribe()
        unlisten()
        document.removeEventListener("focusout", leaveField, true)
        clearTimeout(typing)
        clearTimeout(searching)
      }
      lookAgain()
      return () => {
        stopWatching?.()
        stopWatching = null
      }
    },
    /** Does the step for the person, with the value they gave or its example. One only they may do stays theirs. */
    doStep,
    /** Takes the step as it is, or leaves it for another day. */
    skip: () => {
      const id = idNow()
      if (id !== undefined && !state.isFinished) finish(id, GuideDoer.skipped)
    },
    restart: () => {
      go({})
    },
  }
}

type GuideSession = ReturnType<typeof createGuideSession>

export { createGuideSession, NoticeKind }
export type { GuideNotice, GuideSession, GuideSessionOptions, GuideState }
