"use client"

import { ArrowDownIcon, HandIcon, XIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { ButtonLink } from "@/components/ui/button-link"
import { PageGuideDoIt } from "@/components/ui/page-guide-do-it"
import { noticeWords, stepTitle, usePageGuideLabels, type PageGuideLabels } from "@/components/ui/page-guide-labels"
import { Spinner } from "@/components/ui/spinner"
import type { Guide, GuideStep } from "@/lib/guide"
import { NoticeKind, type GuideSession, type GuideState } from "@/lib/guide-session"
import { Place } from "@/lib/page-step-locate"
import { cn, cssVars } from "@/lib/utils"

type PageGuideCardProps = {
  guide: Guide
  current: GuideStep
  state: GuideState
  session: GuideSession
  /** The anchor of the control it points at, while that can be seen. Without one the card waits in its corner. */
  anchor: string | undefined
  /** On a phone, goes to the bottom of the screen: the control is at the top. */
  isAtEnd: boolean
  /** Brings the control back into view, when it's out of it. */
  onShow: (() => void) | undefined
  onLeave: () => void
  onNavigate?: ((href: string, event: Event) => void) | undefined
}

function waitingWords({ located, elsewhere }: GuideState, { step }: GuideStep, { waiting }: PageGuideLabels) {
  if (elsewhere) return waiting.elsewhere(elsewhere.title)
  switch (located.place) {
    case Place.found:
    case Place.behind:
    case Place.moved:
      return undefined
    case Place.covered:
      return waiting.covered
    case Place.ambiguous:
      return waiting.ambiguous(located.count)
    case Place.hidden:
      return waiting.hidden(located.opener)
    case Place.missing:
      return step.target.scope ? waiting.inside(step.target.scope) : waiting.missing
  }
}

function PageGuideTicks({ guide, state: { done, at } }: Pick<PageGuideCardProps, "guide" | "state">) {
  return (
    <span aria-hidden className="flex min-w-0 items-center gap-px">
      {guide.steps.map(({ step }, index) => (
        <span
          key={step.id}
          className={cn(
            "h-1 w-3 min-w-0 rounded-full transition-colors duration-panel ease-standard",
            done[step.id] !== undefined ? "bg-info" : index === at ? "bg-foreground" : "bg-border",
          )}
        />
      ))}
    </span>
  )
}

function WaitingNote({ words, isSearching }: { words: string; isSearching: boolean }) {
  return (
    <p className="flex gap-inline text-body-sm text-muted-foreground">
      {isSearching ? <Spinner className="mt-px size-4" /> : null}
      {words}
    </p>
  )
}

/** The one thing to do now, beside the control it's about. It leaves by itself when the person has done it. */
function PageGuideCard({
  guide,
  current,
  state,
  session,
  anchor,
  isAtEnd,
  onShow,
  onLeave,
  onNavigate,
}: PageGuideCardProps) {
  const labels = usePageGuideLabels()
  const { at, notice, yours, isWorking, located, elsewhere } = state
  const waiting = waitingWords(state, current, labels)
  return (
    <section
      aria-label={labels.guide(guide.title)}
      data-slot="page-guide-card"
      data-step={current.step.kind}
      data-end={isAtEnd ? "" : undefined}
      data-anchored={anchor === undefined ? undefined : ""}
      style={anchor === undefined ? undefined : cssVars({ "--mark": anchor })}
      // oxlint-disable-next-line eskais/floating-elevation -- it floats beside its control, above the page and its dialogs
      className="pointer-events-auto flex flex-col gap-items surface-floating px-group py-items"
    >
      <header className="flex items-center gap-items">
        <PageGuideTicks guide={guide} state={state} />
        <span className="flex-1 text-caption whitespace-nowrap text-muted-foreground tabular-nums">
          {labels.stepOf(at + 1, guide.steps.length)}
        </span>
        <Button variant="ghost" size="icon" aria-label={labels.leave} className="-me-items" onClick={onLeave}>
          <XIcon />
        </Button>
      </header>
      <div
        key={current.step.id}
        className="flex flex-col gap-inline transition-opacity duration-panel motion-safe:starting:opacity-0"
      >
        <h2 className="text-title-sm text-balance">{stepTitle(current, labels)}</h2>
        {current.say === undefined ? null : <p className="text-body-sm text-muted-foreground">{current.say}</p>}
      </div>
      {waiting === undefined ? null : (
        <WaitingNote words={waiting} isSearching={located.place === Place.missing && !elsewhere} />
      )}
      {yours === undefined ? null : (
        <p className="flex gap-inline text-body-sm text-destructive [&_svg]:mt-px [&_svg]:size-4 [&_svg]:shrink-0">
          <HandIcon />
          <span>{labels.yoursToPress(yours)}</span>
        </p>
      )}
      <output className={cn("text-body-sm text-warning-soft-foreground", notice === null && "sr-only")}>
        {notice === null ? "" : noticeWords(notice, current, labels)}
      </output>
      <footer className="flex flex-wrap items-center gap-inline">
        {elsewhere ? (
          <ButtonLink href={elsewhere.path} size="sm" {...(onNavigate ? { onNavigate } : {})}>
            {labels.goToPage(elsewhere.title)}
          </ButtonLink>
        ) : null}
        {yours === undefined && !elsewhere ? (
          <PageGuideDoIt
            step={current.step}
            isWorking={isWorking}
            isReady={"element" in located}
            onDo={(value) => {
              void session.doStep(value)
            }}
          />
        ) : null}
        {onShow ? (
          <Button variant="outline" size="sm" onClick={onShow}>
            <ArrowDownIcon />
            {labels.showMe}
          </Button>
        ) : null}
        <Button variant="ghost" size="sm" onClick={session.skip}>
          {notice?.kind === NoticeKind.different ? labels.leaveIt : labels.skip}
        </Button>
      </footer>
    </section>
  )
}

export { PageGuideCard }
