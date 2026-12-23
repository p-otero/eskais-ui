"use client"

import { usePart, usePrimitive } from "@ui-sdk/react/primitive"
import { useMemo, useState, useSyncExternalStore } from "react"

import { PageAssistant } from "@/components/ui/page-assistant"
import {
  guideLabels,
  PageGuideLabelsContext,
  stepTitle,
  type PageGuideLabelOverrides,
  type PageGuideLabels,
} from "@/components/ui/page-guide-labels"
import { PageGuideList } from "@/components/ui/page-guide-list"
import { PageGuidePlayer } from "@/components/ui/page-guide-player"
import { pageGuide, type PageGuideOptions } from "@/components/ui/page-guide-primitive"
import { useGuideBook } from "@/components/ui/use-page-guide"
import type { Guide } from "@/lib/guide"
import type { GuideStorage } from "@/lib/guide-progress"
import type { GuideSession } from "@/lib/guide-session"
import { wordsFor } from "@/lib/page-step-value"
import type { PersonDetection } from "@/lib/page-step-watch"

type PageGuideProps = Pick<PageGuideOptions, "active" | "defaultActive" | "onActiveChange"> & {
  guides: readonly Guide[]
  /** Shows the list of guides while none is in progress. `false` leaves starting one to the app. */
  list?: boolean
  /** Where the person's progress is kept: this browser by default. Read when the component mounts. */
  storage?: GuideStorage
  labels?: PageGuideLabelOverrides
  /** Follows a link to another screen with the app's router. Without it the browser loads the page. */
  onNavigate?: (href: string, event: Event) => void
  /** Shows a button that closes the list. */
  onClose?: () => void
  /** Tells a person's actions from a script's. Read when a guide starts. */
  detection?: PersonDetection
}

type Following = { guide: Guide; session: GuideSession }

const noState = () => undefined
const noSubscription = () => () => {}
const readValue = (value: unknown) => ({ value, text: wordsFor(undefined, value) })

function useCurrentStep(following: Following | null, labels: PageGuideLabels) {
  const session = following?.session
  const state = useSyncExternalStore(session?.subscribe ?? noSubscription, session?.get ?? noState, noState)
  const steps = following?.guide.steps ?? []
  const current = state && !state.isFinished ? steps[state.at] : undefined
  if (!state || !current) return { step: null, at: null }
  return { step: stepTitle(current, labels), at: `${String(state.at + 1)}/${String(steps.length)}` }
}

/**
 * Goes along with a person while they do something on the real screen: it points at the next control, moves on when
 * they've done it, in any order, and can do a step for them. Render it once, in the layout, so a guide crosses screens.
 */
function PageGuide({
  guides,
  active,
  defaultActive,
  onActiveChange,
  list = true,
  storage,
  labels,
  onNavigate,
  onClose,
  detection,
}: PageGuideProps) {
  const words = useMemo(() => guideLabels(labels), [labels])
  const { book, progress } = useGuideBook(guides, storage)
  const [following, setFollowing] = useState<Following | null>(null)
  const handle = usePrimitive(pageGuide, {
    active,
    defaultActive,
    onActiveChange,
    guides: guides.map(({ id, title }) => ({ id, title })),
    session: following?.session ?? null,
    readValue,
    ...useCurrentStep(following, words),
  })
  const { instance } = handle
  useSyncExternalStore(
    (onChange) => instance.subscribe(onChange),
    () => instance.get(),
    () => instance.get(),
  )
  const guide = guides.find(({ id }) => id === handle.state.active)
  const { api } = handle
  const player =
    guide && progress?.[guide.id] ? (
      <PageGuidePlayer
        key={guide.id}
        guide={guide}
        book={book}
        detection={detection}
        onSessionChange={(session) => {
          setFollowing(session && { guide, session })
        }}
        onNavigate={onNavigate}
        onLeave={() => {
          api.leave({ reason: "trigger-press" })
        }}
      />
    ) : null
  const listed =
    list && !guide && progress ? (
      <PageGuideList
        guides={guides}
        progress={progress}
        onClose={onClose}
        onOpen={({ id }) => {
          api.start(id, { reason: "trigger-press" })
        }}
      />
    ) : null
  const root = usePart(handle, "root", {}, { "aria-label": words.guides, children: player ?? listed }, "div")
  return (
    <PageAssistant labels={words}>
      <PageGuideLabelsContext value={words}>{root}</PageGuideLabelsContext>
    </PageAssistant>
  )
}

export { PageGuide }
export type { PageGuideProps }
