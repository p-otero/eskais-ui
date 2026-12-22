"use client"

import { ArrowRightIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { ButtonLink } from "@/components/ui/button-link"
import { PageAssistantPanel } from "@/components/ui/page-assistant"
import type { PageRunQuestionProps } from "@/components/ui/page-run-question"
import { RecorderLamp } from "@/components/ui/process-recorder-lamp"
import { useProcessRecorderLabels } from "@/components/ui/process-recorder-labels"
import { useArrival } from "@/components/ui/use-page-assistant"
import type { ProcessSession } from "@/lib/process-session"
import { startOfProcess, type RecordedProcess } from "@/lib/recorded-process"

type ProcessElsewhereProps = Pick<PageRunQuestionProps, "onNavigate"> & {
  process: RecordedProcess
  session: ProcessSession
}

/** A process that starts on another screen: how to get there, and it goes on from where it was once there. */
function ProcessElsewhere({ process, session, onNavigate }: ProcessElsewhereProps) {
  const labels = useProcessRecorderLabels()
  const start = startOfProcess(process)
  useArrival(start?.path, () => {
    session.open(process)
  })
  const { path, title } = start ?? { path: "", title: "" }
  return (
    <PageAssistantPanel
      label={labels.goThere}
      mark={<RecorderLamp />}
      title={process.name}
      description={labels.startsElsewhere(title)}
      footer={
        <>
          <ButtonLink
            href={path}
            onNavigate={(href, event) => {
              session.openOnArrival(process)
              if (onNavigate) onNavigate(href, event)
              else location.assign(href)
            }}
          >
            {labels.goToPage(title)}
            <ArrowRightIcon className="rtl:-scale-x-100" />
          </ButtonLink>
          <Button variant="ghost" onClick={session.toList}>
            {labels.back}
          </Button>
        </>
      }
    >
      <p className="text-body-sm text-muted-foreground">{labels.aboutGoing}</p>
    </PageAssistantPanel>
  )
}

export { ProcessElsewhere }
