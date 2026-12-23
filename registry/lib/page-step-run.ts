import { onRow, StepKind, type PageStep, type Reading, type StepTarget } from "@/lib/page-step"
import {
  OutcomeKind,
  ProblemKind,
  runStep,
  UndoKind,
  undoStep,
  verifyStep,
  type StepOutcome,
  type StepProblem,
  type UndoneStep,
} from "@/lib/page-step-act"
import type { Confirm } from "@/lib/page-step-agent"
import { pause } from "@/lib/page-step-changes"

/* oxlint-disable no-await-in-loop -- a run is one step after another */

/** Where a run is. `confirming` waits for a yes only a person may give; `stuck`, for what to do with a step that can't run. */
const RunStatus = {
  idle: "idle",
  running: "running",
  paused: "paused",
  confirming: "confirming",
  stuck: "stuck",
  done: "done",
  stopped: "stopped",
} as const
type RunStatus = (typeof RunStatus)[keyof typeof RunStatus]

/** What a person says to a stuck run. `useMoved` goes on with the control that looks like the one that moved. */
const RunAnswer = {
  yes: "yes",
  no: "no",
  retry: "retry",
  useMoved: "useMoved",
  skipStep: "skipStep",
  skipLap: "skipLap",
  stop: "stop",
} as const
type RunAnswer = (typeof RunAnswer)[keyof typeof RunAnswer]

/** The steps once, for one row or for the page. */
type RunLap = {
  name?: string | undefined
  steps: PageStep[]
  /** What each step's control held when it was planned, by step id. */
  expected?: Record<string, Reading | undefined> | undefined
}

type LapState = { name: string | undefined; steps: PageStep[]; outcomes: Record<string, StepOutcome>; skipped: boolean }

/** A step whose control a person found again: where it is now, as the lap named here sees it. */
type MovedStep = { id: string; lap: string | undefined; to: StepTarget }

type RunState = {
  status: RunStatus
  laps: LapState[]
  at: { lap: number; step: string } | null
  /** What the waiting step does, in the app's sentence. */
  confirming: string | null
  problem: StepProblem | null
  /** The controls a person found again for the run, to save with its steps. */
  moved: MovedStep[]
}

type RunSettings = {
  /** The pause between steps that lets a person follow them, in milliseconds. @defaultValue 320 */
  pace?: number
  /** How long a background save is given to fail before a lap counts as done, in milliseconds. @defaultValue 450 */
  settle?: number
}

const idleRun: RunState = {
  status: RunStatus.idle,
  laps: [],
  at: null,
  confirming: null,
  problem: null,
  moved: [],
}

/** Runs laps of steps one by one, with pause, stop and a person's answer where one is needed. */
function createRun({ pace = 320, settle = 450 }: RunSettings = {}) {
  const listeners = new Set<() => void>()
  let state = idleRun
  let controller = new AbortController()
  let answerWith: ((answer: RunAnswer) => void) | null = null
  let resumeWith: (() => void) | null = null

  const set = (next: Partial<RunState>) => {
    state = { ...state, ...next }
    for (const listener of listeners) listener()
  }
  const setLap = (index: number, change: (lap: LapState) => Partial<LapState>) => {
    set({ laps: state.laps.map((lap, at) => (at === index ? { ...lap, ...change(lap) } : lap)) })
  }
  const keep = (lap: number, step: PageStep, outcome: StepOutcome) => {
    setLap(lap, ({ outcomes }) => ({ outcomes: { ...outcomes, [step.id]: outcome } }))
  }
  const isAborted = () => controller.signal.aborted

  const ask = (next: Partial<RunState>) =>
    new Promise<RunAnswer>((resolve) => {
      answerWith = resolve
      set(next)
    })

  const resumed = () => {
    if (state.status !== RunStatus.paused) return Promise.resolve()
    return new Promise<void>((resolve) => {
      resumeWith = resolve
    })
  }

  const release = () => {
    const resolve = resumeWith
    resumeWith = null
    resolve?.()
  }

  const confirm: Confirm = async (what) => {
    const answer = await ask({ status: RunStatus.confirming, confirming: what })
    if (answer !== RunAnswer.stop) set({ status: RunStatus.running, confirming: null })
    return answer === RunAnswer.yes
  }

  const retarget = (index: number, step: PageStep, to: StepTarget): PageStep => {
    const next = { ...step, target: to }
    const name = state.laps[index]?.name
    const laps = state.laps.map((lap, at) => {
      if (at < index) return lap
      const own = name === undefined || lap.name === undefined ? next : onRow(next, name, lap.name)
      const steps = lap.steps.map((each) => (each.id === step.id ? { ...each, target: own.target } : each))
      return { ...lap, steps }
    })
    set({ laps })
    set({ moved: [...state.moved.filter(({ id }) => id !== step.id), { id: step.id, lap: name, to }] })
    return next
  }

  const settleLap = async (index: number) => {
    const lap = state.laps[index]
    const changed = (lap?.steps ?? []).filter(
      (step) => step.kind === StepKind.set && lap?.outcomes[step.id]?.kind === OutcomeKind.done,
    )
    if (changed.length === 0) return null
    await pause(settle, controller.signal)
    for (const step of changed) {
      const before = state.laps[index]?.outcomes[step.id]
      if (!before || isAborted()) return null
      const after = await verifyStep(step, before)
      if (after !== before) keep(index, step, after)
      if (after.kind === OutcomeKind.blocked) return { step, problem: after.problem }
    }
    return null
  }

  const runOne = async (index: number, step: PageStep, expected: Reading | undefined) => {
    set({ at: { lap: index, step: step.id } })
    await resumed()
    if (isAborted()) return RunAnswer.stop
    const outcome = await runStep(step, { confirm, signal: controller.signal, expected })
    if (isAborted()) return RunAnswer.stop
    keep(index, step, outcome)
    if (outcome.kind !== OutcomeKind.blocked) return null
    return ask({ status: RunStatus.stuck, problem: outcome.problem })
  }

  const runSteps = async (
    index: number,
    steps: readonly PageStep[],
    expected: RunLap["expected"],
  ): Promise<RunAnswer | null> => {
    const queue = [...steps]
    const acknowledged = new Set<string>()
    for (let at = 0; at < queue.length;) {
      const step = queue[at]!
      const answer = await runOne(index, step, acknowledged.has(step.id) ? undefined : expected?.[step.id])
      const { problem } = state
      if (answer === RunAnswer.stop || isAborted()) return RunAnswer.stop
      if (answer !== null) set({ status: RunStatus.running, problem: null })
      if (answer === RunAnswer.skipLap) return RunAnswer.skipLap
      if (problem?.kind === ProblemKind.stale) acknowledged.add(step.id)
      if (answer === RunAnswer.useMoved && problem?.kind === ProblemKind.moved) {
        queue[at] = retarget(index, step, problem.target)
      } else if (answer !== RunAnswer.retry) at += 1
      await pause(pace, controller.signal)
    }
    return null
  }

  const runLap = async (
    index: number,
    steps: readonly PageStep[],
    expected?: RunLap["expected"],
  ): Promise<RunAnswer | null> => {
    const ended = await runSteps(index, steps, expected)
    if (ended === RunAnswer.stop) return ended
    const failed = ended === null ? await settleLap(index) : null
    if (!failed) {
      if (ended === RunAnswer.skipLap) setLap(index, () => ({ skipped: true }))
      return ended
    }
    const answer = await ask({
      status: RunStatus.stuck,
      problem: failed.problem,
      at: { lap: index, step: failed.step.id },
    })
    if (answer === RunAnswer.stop) return answer
    set({ status: RunStatus.running, problem: null })
    if (answer === RunAnswer.skipLap) setLap(index, () => ({ skipped: true }))
    return answer === RunAnswer.retry ? runLap(index, [failed.step]) : answer
  }

  const answer = (reply: RunAnswer) => {
    const reached = answerWith
    answerWith = null
    if (reply === RunAnswer.stop) controller.abort()
    reached?.(reply)
  }

  const stop = () => {
    controller.abort()
    release()
    answer(RunAnswer.stop)
  }

  return {
    get: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    start: async (laps: readonly RunLap[]) => {
      stop()
      controller = new AbortController()
      const { signal } = controller
      set({
        ...idleRun,
        status: RunStatus.running,
        laps: laps.map(({ name, steps }) => ({ name, steps, outcomes: {}, skipped: false })),
      })
      for (const [index, lap] of laps.entries()) {
        const ended = await runLap(index, state.laps[index]?.steps ?? lap.steps, lap.expected).catch(
          (error: unknown) => {
            if (signal.aborted) return RunAnswer.stop
            throw error
          },
        )
        if (ended === RunAnswer.stop) break
      }
      if (signal !== controller.signal) return state
      set({ status: signal.aborted ? RunStatus.stopped : RunStatus.done, at: null, confirming: null, problem: null })
      return state
    },
    /** What a person says to the question the run waits with. */
    answer,
    pause: () => {
      if (state.status === RunStatus.running) set({ status: RunStatus.paused })
    },
    resume: () => {
      if (state.status !== RunStatus.paused) return
      set({ status: RunStatus.running })
      release()
    },
    stop,
    reset: () => {
      stop()
      set(idleRun)
    },
  }
}

const refuse: Confirm = () => Promise.resolve(false)

function wasSaved(steps: readonly PageStep[], step: PageStep) {
  const { scope } = step.target
  return (
    Boolean(scope) &&
    steps.slice(steps.indexOf(step)).some((each) => each.kind === StepKind.press && each.target.scope === scope)
  )
}

/**
 * What an undo has to tell: every change, and the presses that saved or sent something. A press that only opened a
 * dialog did nothing to undo, and the fields of one that was saved went with its save.
 */
function worthTelling(undone: readonly UndoneStep[]) {
  const saved = new Set(
    undone.flatMap(({ step }) => (step.kind === StepKind.press && step.closes ? [step.target.scope] : [])),
  )
  return undone.filter(({ step, kind }) => {
    if (step.kind === StepKind.press) return step.closes === true || step.item !== undefined || step.confirm
    return kind !== UndoKind.gone || !saved.has(step.target.scope)
  })
}

/** Puts back what a run wrote, last change first, and says what it couldn't. */
async function undoRun({ laps }: RunState): Promise<UndoneStep[]> {
  const undone: UndoneStep[] = []
  for (const { steps, outcomes } of laps.toReversed()) {
    for (const step of steps.toReversed()) {
      const outcome = outcomes[step.id]
      if (outcome?.kind !== OutcomeKind.done) continue
      const result = await undoStep(step, outcome, { confirm: refuse })
      const isUnsaved = result.kind === UndoKind.restored && wasSaved(steps, step)
      undone.push(isUnsaved ? { ...result, kind: UndoKind.unsaved } : result)
    }
  }
  return undone
}

type PageRun = ReturnType<typeof createRun>

export { createRun, idleRun, RunAnswer, RunStatus, undoRun, worthTelling }
export type { LapState, MovedStep, PageRun, RunLap, RunSettings, RunState }
