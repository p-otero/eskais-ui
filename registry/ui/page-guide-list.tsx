"use client"

import { ChevronRightIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { PageAssistantPanel } from "@/components/ui/page-assistant"
import { PageGuideBadge } from "@/components/ui/page-guide-badge"
import { usePageGuideLabels, type PageGuideLabels } from "@/components/ui/page-guide-labels"
import type { Guide } from "@/lib/guide"
import { nextStepOf, type GuideProgress } from "@/lib/guide-progress"

type PageGuideListProps = {
  guides: readonly Guide[]
  progress: Readonly<Record<string, GuideProgress>>
  onOpen: (guide: Guide) => void
  onClose?: (() => void) | undefined
}

function statusOf(guide: Guide, progress: GuideProgress, labels: PageGuideLabels) {
  const { length } = guide.steps
  const next = nextStepOf(guide, progress)
  if (next === -1) return labels.finished
  const hasStarted = guide.steps.some(({ step }) => progress[step.id] !== undefined)
  return hasStarted ? labels.leftAt(next + 1, length) : labels.stepCount(length)
}

function GuideRows({ guides, progress, onOpen }: Omit<PageGuideListProps, "onClose">) {
  const labels = usePageGuideLabels()
  return (
    <ul className="flex flex-col divide-y">
      {guides.map((guide) => (
        <li key={guide.id} className="flex items-center gap-items py-items first:pt-0 last:pb-0">
          <div className="min-w-0 flex-1">
            <p className="text-body font-medium">{guide.title}</p>
            <p className="text-caption text-muted-foreground">{statusOf(guide, progress[guide.id] ?? {}, labels)}</p>
          </div>
          <Button
            variant="ghost"
            size="icon"
            aria-label={labels.follow(guide.title)}
            onClick={() => {
              onOpen(guide)
            }}
          >
            <ChevronRightIcon className="rtl:-scale-x-100" />
          </Button>
        </li>
      ))}
    </ul>
  )
}

/** The guides for this screen, and where the person left each. */
function PageGuideList({ guides, progress, onOpen, onClose }: PageGuideListProps) {
  const labels = usePageGuideLabels()
  const groups = [...new Set(guides.map(({ group }) => group))]
  return (
    <PageAssistantPanel
      folded
      label={labels.guides}
      mark={<PageGuideBadge />}
      title={labels.guides}
      description={labels.aboutGuides}
      onClose={onClose}
    >
      <div className="flex flex-col gap-group">
        {guides.length === 0 ? <p className="text-body-sm text-muted-foreground">{labels.noGuides}</p> : null}
        {groups.map((group) => {
          const members = guides.filter((guide) => guide.group === group)
          const rows = <GuideRows key={group ?? ""} guides={members} progress={progress} onOpen={onOpen} />
          if (group === undefined) return rows
          return (
            <section key={group} aria-label={group} className="flex flex-col gap-items">
              <h3 className="text-caption text-muted-foreground">{group}</h3>
              {rows}
            </section>
          )
        })}
      </div>
    </PageAssistantPanel>
  )
}

export { PageGuideList }
