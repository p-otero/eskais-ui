"use client"

import { ArrowRightIcon, CheckIcon, CircleIcon, MinusIcon, TriangleAlertIcon } from "lucide-react"

import { Icon } from "@/components/ui/icon"
import { usePageAssistantLabels } from "@/components/ui/page-assistant-labels"
import { Spinner } from "@/components/ui/spinner"
import { StepKind, StepValueKind, type PageStep } from "@/lib/page-step"
import { OutcomeKind, type StepOutcome } from "@/lib/page-step-act"
import { sentenceOf } from "@/lib/page-step-words"
import { cn } from "@/lib/utils"

/** How a step, or a whole row of them, is going. */
const StepLook = {
  waiting: "waiting",
  working: "working",
  done: "done",
  partial: "partial",
  skipped: "skipped",
} as const
type StepLook = (typeof StepLook)[keyof typeof StepLook]

function lookOfStep(outcome: StepOutcome | undefined, isCurrent: boolean): StepLook {
  if (outcome?.kind === OutcomeKind.done || outcome?.kind === OutcomeKind.already) return StepLook.done
  if (outcome?.kind === OutcomeKind.blocked) return StepLook.partial
  if (outcome?.kind === OutcomeKind.declined) return StepLook.skipped
  return isCurrent ? StepLook.working : StepLook.waiting
}

const lookIcons = {
  waiting: { icon: CircleIcon, className: "text-border", strokeWidth: 2 },
  done: { icon: CheckIcon, className: "text-success", strokeWidth: 2.5 },
  partial: { icon: TriangleAlertIcon, className: "text-warning", strokeWidth: 2 },
  skipped: { icon: MinusIcon, className: "text-muted-foreground", strokeWidth: 2 },
} as const

function StepLookIcon({ look }: { look: StepLook }) {
  const words = usePageAssistantLabels().look[look]
  if (look === StepLook.working) return <Spinner label={words} className="size-4" />
  // oxlint-disable-next-line shadcn/require-static-classes -- one of four static colours, picked by look
  const { icon, className, strokeWidth } = lookIcons[look]
  return <Icon icon={icon} label={words} strokeWidth={strokeWidth} className={cn("size-4", className)} />
}

type PageStepSentenceProps = {
  step: PageStep
  /** Whether to say which row or form it is in. */
  withWhere?: boolean
  className?: string
}

/** A step as a person would say it, with its value in colour. A variable shows as a blank to fill in. */
function PageStepSentence({ step, withWhere = true, className }: PageStepSentenceProps) {
  const labels = usePageAssistantLabels()
  const { subject, value, where } = sentenceOf(step, labels)
  const isAsked = step.kind === StepKind.set && step.value.kind === StepValueKind.variable
  return (
    <span data-slot="page-step-sentence" className={cn("flex min-w-0 flex-col", className)}>
      <span className="flex min-w-0 flex-wrap items-center gap-x-inline text-body-sm">
        <span className={cn("min-w-0 wrap-break-word", value === undefined && "font-medium")}>{subject}</span>
        {value === undefined ? null : (
          <>
            <Icon
              icon={ArrowRightIcon}
              label={labels.changesTo}
              className="size-3.5 text-muted-foreground rtl:-scale-x-100"
            />
            <span
              className={cn(
                "min-w-0 font-medium wrap-break-word text-info",
                isAsked &&
                  "rounded-sm border border-dashed border-info-border bg-info-soft px-inline text-info-soft-foreground",
              )}
            >
              {isAsked ? labels.asks(value === subject ? undefined : value) : value}
            </span>
          </>
        )}
      </span>
      {where === undefined || !withWhere ? null : (
        <span className="truncate text-caption text-muted-foreground">{where}</span>
      )}
    </span>
  )
}

export { lookOfStep, PageStepSentence, StepLook, StepLookIcon }
export type { PageStepSentenceProps }
