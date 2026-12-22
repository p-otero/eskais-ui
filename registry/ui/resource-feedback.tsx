"use client"

import { useFeedback, type FeedbackNotice } from "@eskais/app-sdk/react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { toastTone } from "@/components/ui/toast"
import { cn } from "@/lib/utils"

function FeedbackAlert({ notice }: { notice: FeedbackNotice }) {
  const { action } = notice
  return (
    <Alert
      live
      tone={toastTone(notice.tone)}
      action={
        action === undefined ? undefined : (
          <Button variant="outline" size="sm" onClick={action.onAction}>
            {action.label}
          </Button>
        )
      }
    >
      <AlertTitle>{notice.title}</AlertTitle>
      {notice.description === undefined ? null : <AlertDescription>{notice.description}</AlertDescription>}
    </Alert>
  )
}

type FeedbackRegionProps = { className?: string }

/**
 * The page's notices: an action's failure whose place is `FeedbackPlace.page`, and its toasts while the `DataLayer`
 * has no `notify`. Put it once where the page tells what happened, at its top. `useFeedback()` draws them your way.
 */
function FeedbackRegion({ className }: FeedbackRegionProps) {
  const notices = useFeedback()
  return (
    <div data-slot="feedback-region" className={cn("flex flex-col gap-items empty:hidden", className)}>
      {notices.map((notice) => (
        <FeedbackAlert key={notice.id} notice={notice} />
      ))}
    </div>
  )
}

export { FeedbackRegion }
export type { FeedbackRegionProps }
