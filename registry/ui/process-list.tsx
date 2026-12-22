"use client"

import { EllipsisIcon, PlayIcon } from "lucide-react"

import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { PageAssistantPanel } from "@/components/ui/page-assistant"
import { RecorderLamp } from "@/components/ui/process-recorder-lamp"
import { useProcessRecorderLabels } from "@/components/ui/process-recorder-labels"
import { RelativeTime } from "@/components/ui/relative-time"
import { Spinner } from "@/components/ui/spinner"
import { usePagePath } from "@/components/ui/use-page-assistant"
import { variablesOf } from "@/lib/page-step"
import { midSentence } from "@/lib/page-step-text"
import { startsHere, type ProcessSession, type ProcessState } from "@/lib/process-session"
import { irreversibleIn, startOfProcess, type RecordedProcess } from "@/lib/recorded-process"

type ProcessActions = {
  session: ProcessSession
  /** Opens the same steps as a guide the person follows. */
  onGuide?: ((process: RecordedProcess) => void) | undefined
}

const MenuItem = { edit: "edit", guide: "guide", remove: "remove" } as const

function useCaption(process: RecordedProcess) {
  const labels = useProcessRecorderLabels()
  const path = usePagePath()
  if (!startsHere(process, path)) return labels.startsOn(startOfProcess(process)?.title ?? "")
  const asked = variablesOf(process.steps).map(({ name }) => midSentence(name))
  const needs = [...(process.perRow ? [labels.rows] : []), ...asked]
  if (needs.length > 0) return labels.asksFor(needs)
  return irreversibleIn(process).length > 0 ? labels.asksNothingIrreversible : labels.asksNothing
}

function ProcessRow({ process, session, onGuide }: ProcessActions & { process: RecordedProcess }) {
  const labels = useProcessRecorderLabels()
  const caption = useCaption(process)
  const { name, lastRun } = process
  return (
    <li className="flex items-center gap-items py-items first:pt-0 last:pb-0">
      <Button
        variant="secondary"
        size="icon"
        aria-label={labels.run(name)}
        onClick={() => {
          session.open(process)
        }}
      >
        <PlayIcon className="fill-current" />
      </Button>
      <div className="min-w-0 flex-1">
        <p className="truncate text-body font-medium">{name}</p>
        <p className="text-caption text-muted-foreground">
          {caption}
          {lastRun ? (
            <>
              {" · "}
              <RelativeTime value={lastRun.at} />
            </>
          ) : null}
        </p>
      </div>
      <DropdownMenu
        onAction={(action) => {
          if (action === MenuItem.edit) session.edit(process)
          if (action === MenuItem.guide) onGuide?.(process)
          if (action === MenuItem.remove) void session.remove(process)
        }}
      >
        <DropdownMenuTrigger variant="ghost" size="icon" aria-label={labels.more(name)}>
          <EllipsisIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem value={MenuItem.edit}>{labels.edit}</DropdownMenuItem>
          {onGuide ? <DropdownMenuItem value={MenuItem.guide}>{labels.guide}</DropdownMenuItem> : null}
          <DropdownMenuItem value={MenuItem.remove} data-destructive data-agent-confirm={labels.removes(name)}>
            {labels.remove}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  )
}

type ProcessListProps = ProcessActions & { state: ProcessState; onClose?: (() => void) | undefined }

/** The person's own processes, each one press away. */
function ProcessList({ state: { processes, failure }, session, onGuide, onClose }: ProcessListProps) {
  const labels = useProcessRecorderLabels()
  const isEmpty = processes?.length === 0
  return (
    <PageAssistantPanel
      label={labels.processes}
      mark={<RecorderLamp />}
      title={labels.processes}
      folded={!isEmpty}
      onClose={onClose}
      footer={
        <Button variant={isEmpty ? "default" : "outline"} onClick={session.record}>
          <span aria-hidden className="size-2.5 rounded-full bg-destructive" />
          {labels.record}
        </Button>
      }
    >
      <div className="flex flex-col gap-group">
        {failure === null ? null : (
          <Alert tone="destructive">
            <AlertDescription>{labels.failed(failure)}</AlertDescription>
          </Alert>
        )}
        {processes === null && failure === null ? <Spinner className="text-muted-foreground" /> : null}
        {isEmpty ? <p className="text-body-sm text-muted-foreground">{labels.noProcesses}</p> : null}
        {processes === null || isEmpty ? null : (
          <ul className="flex flex-col divide-y">
            {processes.map((process) => (
              <ProcessRow key={process.id} process={process} session={session} onGuide={onGuide} />
            ))}
          </ul>
        )}
      </div>
    </PageAssistantPanel>
  )
}

export { ProcessList }
