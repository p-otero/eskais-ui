"use client"

import { ControlMarkLook, ControlRing } from "@/components/ui/control-mark"
import { PageGuideCard } from "@/components/ui/page-guide-card"
import { PageGuideDone } from "@/components/ui/page-guide-done"
import { frameOf, scrollToControl, useAnchorName, useInUpperPart, useInView } from "@/components/ui/use-control-mark"
import { narrowQuery, useMediaQuery } from "@/components/ui/use-media-query"
import { useGuideSession } from "@/components/ui/use-page-guide"
import type { Guide } from "@/lib/guide"
import type { GuideBook } from "@/lib/guide-progress"
import type { GuideSession } from "@/lib/guide-session"
import { elementOfLocated } from "@/lib/page-step-locate"
import type { PersonDetection } from "@/lib/page-step-watch"

type PageGuidePlayerProps = {
  guide: Guide
  book: GuideBook
  detection: PersonDetection | undefined
  onSessionChange: (session: GuideSession | null) => void
  onLeave: () => void
  onNavigate: ((href: string, event: Event) => void) | undefined
}

/** A guide in progress: a ring on the control that's next, and beside it what to do with it. */
function PageGuidePlayer({ onLeave, onNavigate, ...following }: PageGuidePlayerProps) {
  const { guide } = following
  const { session, state } = useGuideSession(following)
  const isNarrow = useMediaQuery(narrowQuery)
  const element = frameOf(elementOfLocated(state.located))
  const inView = useInView(element)
  const isInTheWay = useInUpperPart(element)
  const anchor = useAnchorName(element)
  const current = guide.steps[state.at]
  if (state.isFinished || !current) {
    return <PageGuideDone guide={guide} done={state.done} onRestart={session.restart} onClose={onLeave} />
  }
  const isFar = element !== undefined && inView === false
  return (
    <>
      {element ? (
        <ControlRing
          element={element}
          anchor={anchor}
          look={state.yours === undefined ? ControlMarkLook.pointed : ControlMarkLook.danger}
        />
      ) : null}
      <PageGuideCard
        guide={guide}
        current={current}
        state={state}
        session={session}
        anchor={element && !isFar && !isNarrow ? anchor : undefined}
        isAtEnd={isNarrow && isInTheWay === true}
        onShow={
          isFar
            ? () => {
                scrollToControl(element)
              }
            : undefined
        }
        onLeave={onLeave}
        onNavigate={onNavigate}
      />
    </>
  )
}

export { PageGuidePlayer }
