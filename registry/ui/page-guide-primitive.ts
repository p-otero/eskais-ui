import { createChange, definePrimitive, type ChangeDetails } from "@ui-sdk/core"

import { settled, unavailable } from "@/lib/action-refusal"
import type { GuideSession } from "@/lib/guide-session"
import type { Reading } from "@/lib/page-step"
import { ChangeReason } from "@/lib/change-reason"

/** `trigger-press` for the panel's buttons, `imperative` for an agent or your code. */
type PageGuideChangeReason = typeof ChangeReason.triggerPress | typeof ChangeReason.imperative

type ListedGuide = { id: string; title: string }

type PageGuideOptions = {
  /** The id of the guide the person is following, or `null`. */
  active?: string | null
  defaultActive?: string | null
  /** A guide is starting, ending or being left. `details.cancel()` keeps things as they are. */
  onActiveChange?: (active: string | null, details: ChangeDetails<PageGuideChangeReason>) => void
  guides: ListedGuide[]
  /** The guide in progress, or `null`. */
  session: GuideSession | null
  /** What to do now, in words. */
  step: string | null
  /** The step's number and how many there are, like `2/6`. */
  at: string | null
  readValue: (value: unknown) => Reading
}

type Call = { reason?: PageGuideChangeReason; event?: Event | undefined }

const notFollowing = "isn't available: no guide is in progress"

const pageGuide = definePrimitive({
  name: "page-guide",
  options: {
    active: "value",
    defaultActive: "value",
    onActiveChange: "callback",
    guides: "value",
    session: "value",
    step: "value",
    at: "value",
    readValue: "callback",
  },
  controlled: ["active"],
  state: ({ active, defaultActive, guides, step, at }: PageGuideOptions) => ({
    active: active === undefined ? (defaultActive ?? null) : active,
    guides: guides.map(({ title }) => title),
    step,
    at,
  }),
  sync: ({ active, guides, step, at }) => ({
    ...(active === undefined ? {} : { active }),
    guides: guides.map(({ title }) => title),
    step,
    at,
  }),
  api: (context) => {
    const change = createChange(context)
    const setActive = (next: string | null, action: string, { reason = "imperative", event }: Call = {}) => {
      if (context.store.get().active === next) return true
      return settled(change("active", next, { reason, event }), action, { reason, event })
    }
    const sessionFor = (action: string) => {
      const { session } = context.options()
      if (!session || session.get().isFinished) return unavailable(action, notFollowing)
      return session
    }
    return {
      /** Starts a guide by its title or id, or goes on where the person left it. */
      start(guide: unknown, call?: Call) {
        const { guides } = context.options()
        const found = guides.find(({ id, title }) => id === guide || title === guide)
        if (!found) return unavailable("start", `can't find a guide called "${String(guide)}"`, call)
        return setActive(found.id, "start", call)
      },
      /** Leaves the guide where it is, to go on another day. */
      leave: (call?: Call) => setActive(null, "leave", call),
      /** Does the step for the person: `doStep("Spring sale")` for one that asks what to write. */
      doStep(value?: unknown) {
        const session = sessionFor("doStep")
        const { yours, elsewhere } = session.get()
        if (yours !== undefined)
          return unavailable("doStep", `isn't available: only the person may decide this. ${yours}`)
        if (elsewhere)
          return unavailable("doStep", `isn't available: the step is on "${elsewhere.title}", another screen`)
        return session.doStep(value === undefined ? undefined : context.options().readValue(value)).then(() => true)
      },
      skip() {
        sessionFor("skip").skip()
        return true
      },
      /** Starts the guide again from its first step. */
      restart() {
        const { session } = context.options()
        if (!session) return unavailable("restart", notFollowing)
        session.restart()
        return true
      },
    }
  },
  slots: (slot) => ({
    root: slot({ role: "group", attrs: ({ active }) => ({ "data-active": active === null ? undefined : "" }) }),
  }),
  agent: { actions: ["start", "leave", "doStep", "skip", "restart"] },
})

export { pageGuide }
export type { PageGuideChangeReason, PageGuideOptions }
