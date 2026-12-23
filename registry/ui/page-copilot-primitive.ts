import { definePrimitive } from "@ui-sdk/core"

import { unavailable } from "@/lib/action-refusal"
import { stringOf } from "@/lib/narrow"
import { fitToStep, isReading } from "@/lib/copilot-check"
import {
  correctStep,
  dropStep,
  insistOnStep,
  lapOf,
  restoreStep,
  StandingKind,
  willRun,
  type Standing,
} from "@/lib/copilot-plan"
import { CopilotPhase, type CopilotSession, type CopilotState } from "@/lib/copilot-session"
import { StepKind } from "@/lib/page-step"
import { RunStatus, type PageRun } from "@/lib/page-step-run"

type PageCopilotOptions = {
  session: CopilotSession
  ask: (request: string) => Promise<CopilotState>
  run: PageRun
  undo: () => Promise<unknown>
  /** Keeps the run's steps as a process, when the app takes them. */
  save: ((name?: string) => Promise<unknown>) | null
  standings: Standing[]
  /** Why a proposed step won't run, or why a value doesn't fit, in the panel's words. */
  explain: (standing: Standing) => string | undefined
  phase: CopilotPhase
  request: string
  /** Each step in words, with where it stands. */
  steps: string[]
  status: RunStatus
  /** What the run waits for a person to decide. */
  question: string | null
}

const unfinished: readonly RunStatus[] = [RunStatus.running, RunStatus.paused, RunStatus.confirming, RunStatus.stuck]
const over: readonly RunStatus[] = [RunStatus.done, RunStatus.stopped]

const pageCopilot = definePrimitive({
  name: "page-copilot",
  options: {
    session: "value",
    ask: "callback",
    run: "value",
    undo: "callback",
    save: "value",
    standings: "value",
    explain: "callback",
    phase: "string",
    request: "string",
    steps: "list",
    status: "string",
    question: "value",
  },
  controlled: ["phase", "request", "steps", "status", "question"],
  state: ({ phase, request, steps, status, question }: PageCopilotOptions) => ({
    phase,
    request,
    steps,
    status,
    question,
  }),
  sync: ({ phase, request, steps, status, question }) => ({ phase, request, steps, status, question }),
  api: (context) => {
    const { options } = context
    const status = () => options().run.get().status
    const isRunning = () => unfinished.includes(status())
    const running = (action: string) => isRunning() || unavailable(action, "isn't available: no plan is running")
    const reviewing = (action: string) => {
      const { session } = options()
      if (session.get().phase !== CopilotPhase.reviewing || status() !== RunStatus.idle) {
        return unavailable(action, "isn't available: there is no plan to change before it runs")
      }
      return session
    }
    const proposalAt = (action: string, which: unknown) => {
      const proposals = reviewing(action).get().plan?.proposals ?? []
      const number = typeof which === "number" ? which : Number(which)
      const index = Number.isInteger(number) ? number - 1 : proposals.findIndex(({ step }) => step.id === which)
      const proposal = proposals[index]
      if (!proposal) return unavailable(action, `can't find step ${String(which)}: give its number, from 1`)
      return proposal
    }
    return {
      /** Asks for steps that do what the request says on this screen, and resolves once they're proposed. */
      async ask(request: unknown) {
        if (isRunning()) return unavailable("ask", "isn't available while a plan runs")
        if (typeof request !== "string" || request.trim() === "")
          return unavailable("ask", "takes what to do, in words")
        const { plan, reply } = await options().ask(request)
        if (plan) return true
        const why = reply && "failed" in reply ? reply.failed : (reply?.unsure ?? "no steps came back")
        return unavailable("ask", `got no steps: ${why}`)
      },
      /** Stops asking the model. */
      cancel() {
        const { session } = options()
        if (session.get().phase !== CopilotPhase.proposing) {
          return unavailable("cancel", "isn't available: no proposal is on its way")
        }
        session.cancel()
        return true
      },
      /** Leaves a step out of the plan, by its number. */
      drop(step: unknown) {
        const {
          step: { id },
        } = proposalAt("drop", step)
        options().session.edit((plan) => dropStep(plan, id))
        return true
      },
      /** Takes a step back into the plan, by its number. */
      restore(step: unknown) {
        const {
          step: { id },
        } = proposalAt("restore", step)
        options().session.edit((plan) => restoreStep(plan, id))
        return true
      },
      /** Gives a step another value: `correct(2, "Paused")`. */
      correct(step: unknown, value: unknown) {
        const proposal = proposalAt("correct", step)
        if (proposal.step.kind !== StepKind.set) return unavailable("correct", "isn't available: that step presses")
        const fitted = fitToStep(proposal.step, value, proposal)
        if (!isReading(fitted)) {
          const why = options().explain({ kind: StandingKind.invalid, invalid: fitted }) ?? ""
          return unavailable("correct", `can't take ${stringOf(value)}. ${why}`)
        }
        options().session.edit((plan) => correctStep(plan, proposal.step.id, fitted))
        return true
      },
      /** Keeps a step over a value a person changed since it was proposed. */
      insist(step: unknown) {
        const proposal = proposalAt("insist", step)
        const plan = options().session.get().plan
        const standing = options().standings[plan?.proposals.indexOf(proposal) ?? -1]
        if (standing?.kind !== StandingKind.changed) return unavailable("insist", "isn't available: nobody changed it")
        options().session.edit((current) => insistOnStep(current, proposal.step.id, standing.now))
        return true
      },
      /** Runs the steps that are kept and can run. Destructive ones wait for a person. */
      apply() {
        const plan = reviewing("apply").get().plan
        const { standings, run } = options()
        if (!plan) return unavailable("apply", "isn't available: there is no plan")
        const ready = plan.proposals.filter((proposal, index) => willRun(proposal, standings[index]))
        if (ready.length === 0) return unavailable("apply", "isn't available: no step of the plan can run")
        void run.start([lapOf(plan, standings)])
        return true
      },
      pause() {
        running("pause")
        const { run } = options()
        if (run.get().status === RunStatus.paused) return true
        if (run.get().status !== RunStatus.running) {
          return unavailable("pause", "isn't available: the run waits for an answer")
        }
        run.pause()
        return true
      },
      resume() {
        running("resume")
        options().run.resume()
        return true
      },
      /** Ends the run after the step it's on. */
      stop() {
        running("stop")
        options().run.stop()
        return true
      },
      /** Puts back what the run wrote, where a person hasn't changed it since. */
      undo() {
        if (!over.includes(status())) return unavailable("undo", "isn't available: no run has just ended")
        return options()
          .undo()
          .then(() => true)
      },
      /** Keeps what ran as a process, to repeat it any day. */
      save(name?: unknown) {
        const { save } = options()
        if (!save) return unavailable("save", "isn't available: this app keeps no processes")
        if (!over.includes(status())) return unavailable("save", "isn't available: no run has just ended")
        return save(typeof name === "string" && name.trim() !== "" ? name : undefined).then(() => true)
      },
      /** Puts the plan away, to ask for something else. */
      discard() {
        const { session, run } = options()
        if (isRunning()) return unavailable("discard", "isn't available while a plan runs: stop it first")
        if (session.get().phase === CopilotPhase.asking) return true
        run.reset()
        session.discard()
        return true
      },
    }
  },
  slots: (slot) => ({
    root: slot({
      role: "group",
      attrs: ({ phase, status }) => ({ "data-phase": phase, "data-status": status }),
    }),
  }),
  agent: {
    actions: [
      "ask",
      "cancel",
      "drop",
      "restore",
      "correct",
      "insist",
      "apply",
      "pause",
      "resume",
      "stop",
      "undo",
      "save",
      "discard",
    ],
  },
})

export { pageCopilot }
export type { PageCopilotOptions }
