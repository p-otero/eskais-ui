import { answersOf, type CopilotAnswer, type ProposeSteps } from "@/lib/copilot-answer"
import { checkAnswer, type CheckCache } from "@/lib/copilot-check"
import { readCopilotPage } from "@/lib/copilot-page"
import type { CopilotPlan } from "@/lib/copilot-plan"

/** Where the copilot is: waiting for a request, getting steps for one, or showing them to the person. */
const CopilotPhase = { asking: "asking", proposing: "proposing", reviewing: "reviewing" } as const
type CopilotPhase = (typeof CopilotPhase)[keyof typeof CopilotPhase]

/** Why a request got no plan: what the model said, or what it failed with. */
type CopilotReply = { unsure: string | undefined } | { failed: string }

type CopilotState = {
  phase: CopilotPhase
  request: string
  /** The steps so far: they arrive one by one while a model streams them. */
  plan: CopilotPlan | null
  reply: CopilotReply | null
}

const startState: CopilotState = { phase: CopilotPhase.asking, request: "", plan: null, reply: null }

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

/** A request, the steps a model proposes for it as they arrive, and the person's changes to them. */
function createCopilotSession() {
  const listeners = new Set<() => void>()
  let state = startState
  let controller = new AbortController()

  const set = (next: Partial<CopilotState>) => {
    state = { ...state, ...next }
    for (const listener of listeners) listener()
  }

  const show = async (request: string, answer: CopilotAnswer, isOver: boolean, cache: CheckCache) => {
    const proposals = await checkAnswer(answer, isOver, cache)
    controller.signal.throwIfAborted()
    set({ plan: { request, says: answer.says, proposals } })
    return proposals.length
  }

  const propound = async (request: string, propose: ProposeSteps, signal: AbortSignal) => {
    const cache: CheckCache = new Map()
    let last: CopilotAnswer = {}
    let shown = 0
    for await (const answer of answersOf(propose({ request, page: readCopilotPage(), signal }))) {
      signal.throwIfAborted()
      last = answer
      if ((answer.steps?.length ?? 0) - 1 > shown) shown = await show(request, answer, false, cache)
    }
    const count = await show(request, last, true, cache)
    if (count > 0) set({ phase: CopilotPhase.reviewing })
    else set({ phase: CopilotPhase.asking, plan: null, reply: { unsure: last.unsure } })
  }

  const cancel = () => {
    controller.abort()
    if (state.phase === CopilotPhase.proposing) set({ phase: CopilotPhase.asking, plan: null })
  }

  return {
    get: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    /** Asks for steps, and resolves once they are all in, or the model had none. */
    ask: async (request: string, propose: ProposeSteps) => {
      cancel()
      controller = new AbortController()
      const { signal } = controller
      set({ phase: CopilotPhase.proposing, request, plan: null, reply: null })
      try {
        await propound(request, propose, signal)
      } catch (error) {
        if (!signal.aborted) set({ phase: CopilotPhase.asking, plan: null, reply: { failed: messageOf(error) } })
      }
      return state
    },
    /** Stops asking the model. */
    cancel,
    edit: (change: (plan: CopilotPlan) => CopilotPlan) => {
      if (state.plan) set({ plan: change(state.plan) })
    },
    /** Puts the plan away, to ask for something else. */
    discard: () => {
      cancel()
      set({ phase: CopilotPhase.asking, plan: null, reply: null })
    },
  }
}

type CopilotSession = ReturnType<typeof createCopilotSession>

export { CopilotPhase, createCopilotSession }
export type { CopilotReply, CopilotSession, CopilotState }
