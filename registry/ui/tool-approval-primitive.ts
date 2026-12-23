import { announce, definePrimitive } from "@ui-sdk/core"

import { unavailable } from "@/lib/action-refusal"

export const ToolApprovalState = {
  pending: "pending",
  approved: "approved",
  rejected: "rejected",
  expired: "expired",
  superseded: "superseded",
} as const
export type ToolApprovalState = (typeof ToolApprovalState)[keyof typeof ToolApprovalState]
export const ToolApprovalDecision = {
  approve: "approve",
  reject: "reject",
} as const
export type ToolApprovalDecision = (typeof ToolApprovalDecision)[keyof typeof ToolApprovalDecision]
/** What a decision is about: the request's id and the server's digest of what it shows. */
type ToolApprovalTarget = { id: string; revision: string }

type ToolApprovalOptions = {
  /** Everything the request shows, as one string: a new one means the person hasn't seen it yet. */
  requestKey: string
  target: ToolApprovalTarget
  state: ToolApprovalState
  onApprove?: (target: ToolApprovalTarget) => unknown
  onReject?: (target: ToolApprovalTarget) => unknown
  /** Read once when the request changes on screen. */
  changedAnnouncement?: string
  /** Read once when it expires. */
  expiredAnnouncement?: string
  /** What an agent reads: the tool, the risk, the exact arguments and the summary rows. */
  description?: readonly { value: string; label: string }[]
}

type ToolApprovalStore = {
  key: string
  state: ToolApprovalState
  /** The request the person last saw as it is; another key means it changed and Approve waits. */
  acknowledged: string
  pending: ToolApprovalDecision | null
  /** A decision the app took for this request, until it changes `state`. */
  sent: ToolApprovalDecision | null
  error: unknown
  expired: boolean
}

/** Presses this soon after the request appears, changes, moves or comes out from under something are ignored. */
const SETTLE_MS = 500

const now = () => (typeof performance === "undefined" ? Date.now() : performance.now())

const decisionNames = { approve: "approve", reject: "reject" } satisfies Record<ToolApprovalDecision, string>

const toolApproval = definePrimitive({
  name: "tool-approval",
  options: {
    requestKey: "string",
    target: "value",
    state: "string",
    onApprove: "callback",
    onReject: "callback",
    changedAnnouncement: "string",
    expiredAnnouncement: "string",
    description: "value",
  },
  state: (options: ToolApprovalOptions): ToolApprovalStore => ({
    key: options.requestKey,
    state: options.state,
    acknowledged: options.requestKey,
    pending: null,
    sent: null,
    error: null,
    expired: false,
  }),
  sync: (options) => ({ state: options.state }),
  api: (context) => {
    let shiftedAt = Number.NEGATIVE_INFINITY

    context.onOptions((options) => {
      const current = context.store.get()
      if (options.requestKey === current.key) return
      shiftedAt = now()
      context.store.set({ key: options.requestKey, pending: null, sent: null, error: null, expired: false })
      if (options.changedAnnouncement && options.requestKey !== current.acknowledged) {
        announce(options.changedAnnouncement, { priority: "assertive" })
      }
    })

    const settling = () => now() - shiftedAt < SETTLE_MS

    const blockedReason = (decision: ToolApprovalDecision): string | null => {
      const state = context.store.get()
      if (state.state !== ToolApprovalState.pending) return `the request is ${state.state}`
      if (state.expired) return "the request has expired"
      if (state.pending !== null) return "a decision is being sent"
      if (state.sent !== null) return "a decision was already sent"
      if (decision === ToolApprovalDecision.approve && state.acknowledged !== state.key) {
        return "the request changed, and a person has to review it again"
      }
      if (settling()) return "the request appeared or moved less than half a second ago"
      return null
    }

    const decide = (decision: ToolApprovalDecision, event?: Event) => {
      const why = blockedReason(decision)
      if (why) return unavailable(decisionNames[decision], `isn't available: ${why}`, { event })
      const options = context.options()
      const run = decision === ToolApprovalDecision.approve ? options.onApprove : options.onReject
      if (!run)
        return unavailable(
          decisionNames[decision],
          `isn't offered: there is no on${decision === ToolApprovalDecision.approve ? "Approve" : "Reject"}`,
          { event },
        )
      const key = context.store.get().key
      const target = { ...options.target }
      context.store.set({ pending: decision, error: null })
      const current = () => context.store.get().key === key
      return new Promise<unknown>((resolve) => {
        resolve(run(target))
      }).then(
        () => {
          if (current()) context.store.set({ pending: null, sent: decision })
          return true
        },
        (error: unknown) => {
          if (current()) context.store.set({ pending: null, error })
          throw error
        },
      )
    }

    return {
      /** Records that the request moved or came into view: presses wait half a second again. */
      shifted() {
        shiftedAt = now()
      },
      settling,
      blockedReason,
      /** The person read the changed request again: Approve comes back after half a second. */
      acknowledge(event?: Event) {
        const state = context.store.get()
        if (state.acknowledged === state.key) return true
        if (settling())
          return unavailable("acknowledge", "isn't available: the request changed a moment ago", { event })
        shiftedAt = now()
        context.store.set({ acknowledged: state.key })
        return true
      },
      /** Approves through `onApprove`, with the id and revision on screen; an agent needs `agentApproval="confirm"`. */
      approve(event?: Event) {
        return decide("approve", event)
      },
      reject(event?: Event) {
        return decide("reject", event)
      },
      /** Marks the request expired, once: deciding stops and the expiry is announced. */
      expire() {
        if (context.store.get().expired) return
        context.store.set({ expired: true })
        const { expiredAnnouncement } = context.options()
        if (expiredAnnouncement) announce(expiredAnnouncement)
      },
      describe: () => [...(context.options().description ?? [])],
    }
  },
  slots: (slot) => ({
    root: slot<{}, ToolApprovalStore & { changed: boolean }>({
      role: "group",
      state: (state) => ({ ...state, changed: state.acknowledged !== state.key }),
      attrs: (state) => ({
        "aria-busy": state.pending === null ? undefined : "true",
        "data-state": state.expired && state.state === ToolApprovalState.pending ? "expired" : state.state,
        "data-changed": state.acknowledged === state.key ? undefined : "",
        "data-pending": state.pending ?? undefined,
      }),
    }),
  }),
  agent: { actions: [], items: (api) => api.describe() },
})

type ToolApprovalDecisionOptions = {
  decide?: (event?: Event) => unknown
}

/** One decision, for an agent whose person confirms it: rendered only with `agentApproval="confirm"`. */
const toolApprovalDecision = definePrimitive({
  name: "tool-approval-decision",
  options: { decide: "callback" },
  state: (_options: ToolApprovalDecisionOptions) => ({}),
  api: (context) => ({
    /** Runs the decision; it waits for a person through the part's `data-agent-confirm`. */
    decide(event?: Event) {
      const run = context.options().decide
      if (!run) return unavailable("decide", "isn't offered here", { event })
      return run(event)
    },
  }),
  slots: (slot) => ({ root: slot({ role: "group" }) }),
  agent: { actions: ["decide"] },
})

export { SETTLE_MS, toolApproval, toolApprovalDecision }
export type { ToolApprovalOptions, ToolApprovalStore, ToolApprovalTarget }
