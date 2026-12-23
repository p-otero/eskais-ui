"use client"

import { CheckIcon, MinusIcon, RotateCcwIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { PageAssistantPanel } from "@/components/ui/page-assistant"
import { PageGuideBadge } from "@/components/ui/page-guide-badge"
import { stepTitle, usePageGuideLabels } from "@/components/ui/page-guide-labels"
import type { Guide } from "@/lib/guide"
import { GuideDoer, type GuideProgress } from "@/lib/guide-progress"

type PageGuideDoneProps = { guide: Guide; done: GuideProgress; onRestart: () => void; onClose: () => void }

/** The end of a guide: what got done, and who did it. */
function PageGuideDone({ guide, done, onRestart, onClose }: PageGuideDoneProps) {
  const labels = usePageGuideLabels()
  const didAll = guide.steps.every(({ step }) => done[step.id] === GuideDoer.person)
  return (
    <PageAssistantPanel
      label={labels.complete}
      mark={<PageGuideBadge />}
      title={labels.complete}
      description={didAll ? labels.completeAlone : guide.title}
      footer={
        <>
          <Button onClick={onClose}>{labels.ready}</Button>
          <Button variant="ghost" onClick={onRestart}>
            <RotateCcwIcon />
            {labels.again}
          </Button>
        </>
      }
    >
      <ol className="flex flex-col gap-inline">
        {guide.steps.map((each) => {
          const doer = done[each.step.id] ?? GuideDoer.skipped
          return (
            <li key={each.step.id} className="flex items-start gap-items text-body-sm">
              <span className="flex h-(--type-body-sm-leading) items-center">
                {doer === GuideDoer.skipped ? (
                  <MinusIcon className="size-4 text-muted-foreground" />
                ) : (
                  <CheckIcon className="size-4 text-success" strokeWidth={2.5} />
                )}
              </span>
              <span>
                {stepTitle(each, labels)}
                {doer === GuideDoer.person ? null : (
                  <span className="text-muted-foreground"> · {labels.doer[doer]}</span>
                )}
              </span>
            </li>
          )
        })}
      </ol>
    </PageAssistantPanel>
  )
}

export { PageGuideDone }
