import { FeedbackPlace } from "../core/constants.ts"
import { inProduction, warnInDevelopment } from "../core/development.ts"
import { NoticeTone, type Notice, type Notify } from "./notice.ts"

/** A notice the page shows: one per action, the last of its runs. */
export type FeedbackNotice = Notice & {
  readonly id: number
  readonly place: FeedbackPlace
  /** The action whose run it tells of. */
  readonly source: string
}

/** The page's notices: what `useFeedback` reads, and the toasts when the `DataLayer` has no `notify`. */
export type FeedbackStore = {
  subscribe: (listener: () => void) => () => void
  get: () => readonly FeedbackNotice[]
  /** Shows how `source`'s run ended at `place`, over its last notice; a toast goes to `notify` when there is one. */
  show: (notice: Notice, place: FeedbackPlace, source: string) => void
  /** Takes `source`'s notice away: its next run went through. */
  clear: (source: string) => void
  /** Where toasts go from now on: the app's `toast`, or the region without one. */
  route: (notify: Notify | undefined) => void
}

const unshown =
  "An action's notice had nowhere to show: pass the <DataLayer> a `notify` (Eskais UI's `showNotice` puts it in the <ToastStack />), show `useFeedback()` under it (Eskais UI's <FeedbackRegion />), or handle the run's result."

// Spec: with no region and no `notify` a notice reaches nobody; the run's result still carries the typed failure.
function reportUnseen(notice: Notice) {
  if (inProduction()) return
  // oxlint-disable-next-line no-console -- Spec: a notice nobody sees is a developer's mistake, said in the console
  if (notice.tone === NoticeTone.error) console.error(`${unshown}\n${notice.title}`)
  else warnInDevelopment(`${unshown}\n${notice.title}`)
}

export function createFeedback(): FeedbackStore {
  let notify: Notify | undefined
  let notices: readonly FeedbackNotice[] = []
  let next = 0
  const listeners = new Set<() => void>()
  const set = (changed: readonly FeedbackNotice[]) => {
    notices = changed
    for (const listener of listeners) listener()
  }
  const clear = (source: string) => {
    if (notices.some((notice) => notice.source === source)) set(notices.filter((notice) => notice.source !== source))
  }
  return {
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    get: () => notices,
    show: (notice, place, source) => {
      if (place === FeedbackPlace.toast && notify) {
        clear(source)
        notify(notice)
        return
      }
      if (listeners.size === 0) reportUnseen(notice)
      next += 1
      set([...notices.filter((shown) => shown.source !== source), { ...notice, id: next, place, source }])
    },
    clear,
    route: (given) => {
      notify = given
    },
  }
}
