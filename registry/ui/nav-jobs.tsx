"use client"

import { DecisionKind } from "@eskais/app-sdk"
import { isFinished, saveDownload } from "@eskais/app-sdk/blocks"
import { actionLabelsOf, workLabelsOf } from "@eskais/app-sdk"
import { JobState, type AnyJob, type JobRun } from "@eskais/app-sdk/live"
import { useAgentSession, useLabels } from "@eskais/app-sdk/react"
import { useDataLayer, useErrorText } from "@eskais/app-sdk/react"
import { useJobs } from "@eskais/app-sdk/live/react"
import { createParts } from "@ui-sdk/react/primitive"
import { ListChecksIcon, XIcon } from "lucide-react"
import { useMemo, type MouseEvent } from "react"

import { Button } from "@/components/ui/button"
import { Link } from "@/components/ui/link"
import { isPlainClick } from "@/components/ui/link-primitive"
import { navJobs, type NavJobsHandle } from "@/components/ui/nav-jobs-primitive"
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover"
import { Progress, ProgressLabel, ProgressTrack, ProgressValue } from "@/components/ui/progress"
import { toast } from "@/components/ui/toast"
import { Tone } from "@/lib/tone"
import { cn } from "@/lib/utils"

const { Root: JobsRoot } = createParts(navJobs, { root: "span" })

type NavJobsProps = {
  /** The jobs whose runs it shows, as `defineJob` made them. Keep the array stable (a module constant). */
  jobs: readonly AnyJob[]
  /** Toasts when a run ends; true by default. */
  notify?: boolean
  className?: string
}

const toneOf = (state: JobState) =>
  state === JobState.failed ? Tone.destructive : state === JobState.done ? Tone.success : undefined

function useJobLabels(jobs: readonly AnyJob[]) {
  const { locale } = useDataLayer()
  return useMemo(() => new Map(jobs.map((job) => [job.id, job.label(locale)])), [jobs, locale])
}

function RunRow({ run, label, job }: { run: JobRun; label: string; job: AnyJob | undefined }) {
  const { errors, localeCode: locale } = useDataLayer()
  const labels = useLabels(actionLabelsOf)
  const errorText = useErrorText()
  const work = useLabels(workLabelsOf)
  const total = run.progress?.total
  const going = !isFinished(run)
  const percent = total === undefined || total === 0 ? null : ((run.progress?.done ?? 0) / total) * 100
  const status =
    going && total !== undefined ? work.jobProgress(run.progress?.done ?? 0, total, locale) : work.jobStates[run.status]
  const save = (event: MouseEvent, url: string) => {
    if (!isPlainClick(event.nativeEvent)) return
    event.preventDefault()
    saveDownload(url).catch((error: unknown) => {
      toast.error(labels.failed, { description: errorText(errors.classify(error)) })
    })
  }
  const { download } = run
  return (
    <li data-slot="nav-jobs-run" data-state={run.status} className="flex flex-col gap-inline">
      <Progress value={going ? percent : 100} tone={toneOf(run.status)} getValueLabel={() => status}>
        <ProgressLabel className="min-w-0 truncate">{label}</ProgressLabel>
        <ProgressValue formatValue={() => status} />
        <ProgressTrack />
      </Progress>
      {run.status === JobState.failed && run.error ? (
        <p className="text-body-sm text-destructive">{errorText(run.error)}</p>
      ) : run.message === undefined || !going ? null : (
        <p className="text-body-sm text-muted-foreground">{run.message}</p>
      )}
      <div className="flex flex-wrap items-center justify-end gap-items">
        {download === undefined ? null : (
          <Link
            href={download}
            download
            fast={false}
            variant="standalone"
            className="text-body-sm"
            onClick={(event) => {
              save(event, download)
            }}
          >
            {work.download(label)}
          </Link>
        )}
        {going && job?.checkCancel(run.key).kind === DecisionKind.allowed ? (
          <Button variant="ghost" size="sm" aria-label={work.cancelJob(label)} onClick={() => void job.cancel(run.key)}>
            {labels.cancel}
          </Button>
        ) : null}
        {going ? null : (
          <Button variant="ghost" size="icon" aria-label={work.dismissJob(label)} onClick={() => job?.dismiss(run.key)}>
            <XIcon />
          </Button>
        )}
      </div>
    </li>
  )
}

/**
 * The runs of `defineJob`s in a popover. Runs a reload left are picked up again. Agents cancel or dismiss a run by
 * its label through the `nav-jobs` group.
 */
function NavJobs({ jobs, notify = true, className }: NavJobsProps) {
  const { errors } = useDataLayer()
  const labels = useLabels(actionLabelsOf)
  const session = useAgentSession()
  const errorText = useErrorText()
  const names = useJobLabels(jobs)
  const work = useLabels(workLabelsOf)
  const runs = useJobs(jobs, {
    onSettled(run, job) {
      if (!notify) return
      const label = names.get(job.id) ?? job.id
      if (run.status === JobState.done) toast.success(work.jobDone(label))
      if (run.status === JobState.failed)
        toast.error(work.jobFailed(label), { description: run.error ? errorText(run.error) : undefined })
    },
  })
  const jobOf = (run: JobRun) => jobs.find((job) => job.id === run.job)
  const labelOf = (run: JobRun) => names.get(run.job) ?? run.job
  const running = runs.filter((run) => !isFinished(run)).length
  const name = running === 0 ? work.jobs : work.jobsRunning(running)

  const find = (wanted: unknown) =>
    runs.find((run) => run.key === wanted) ?? runs.findLast((run) => labelOf(run) === wanted)
  const handle: NavJobsHandle = {
    refusal: labels.refusal,
    runs: () => runs.map((run) => ({ value: run.key, label: `${labelOf(run)}: ${work.jobStates[run.status]}` })),
    refuseCancel(wanted) {
      const run = find(wanted)
      const allowed = run ? jobOf(run)?.checkCancel(run.key, { notAllowed: work.cantCancel }) : undefined
      return allowed?.kind === DecisionKind.allowed ? undefined : (allowed?.reason ?? work.cantCancel)
    },
    cancel: async (wanted) => {
      const run = find(wanted)
      if (run) await jobOf(run)?.cancel(run.key, { session, errors })
    },
    refuseDismiss(wanted) {
      const run = find(wanted)
      return run && isFinished(run) ? undefined : work.jobStates[run?.status ?? JobState.running]
    },
    dismiss(wanted) {
      const run = find(wanted)
      if (run) jobOf(run)?.dismiss(run.key)
    },
  }

  return (
    <>
      <Popover>
        <PopoverTrigger
          variant="ghost"
          size="icon"
          aria-label={name}
          data-running={running > 0 ? "" : undefined}
          className={cn("relative", className)}
        >
          <ListChecksIcon />
          {running === 0 ? null : (
            <span
              aria-hidden
              className="absolute -end-px -top-px flex size-4 items-center justify-center rounded-full bg-primary text-caption text-primary-foreground tabular-nums"
            >
              {running}
            </span>
          )}
        </PopoverTrigger>
        <PopoverContent className="w-80">
          <PopoverTitle>{work.jobs}</PopoverTitle>
          {runs.length === 0 ? (
            <p className="text-body-sm text-muted-foreground">{work.noJobs}</p>
          ) : (
            <ul className="flex flex-col gap-group">
              {runs.toReversed().map((run) => (
                <RunRow key={run.key} run={run} label={labelOf(run)} job={jobOf(run)} />
              ))}
            </ul>
          )}
        </PopoverContent>
      </Popover>
      <JobsRoot handle={handle} aria-label={work.jobs} className="sr-only" />
    </>
  )
}

export { NavJobs }
export type { NavJobsProps }
