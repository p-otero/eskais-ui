"use client"

import { isFinished, JobState, type AnyJob, type JobRun } from "@eskais/app-sdk"
import { useDataLayer, useErrorText, useJobs } from "@eskais/app-sdk/react"
import { createParts } from "@ui-sdk/react/primitive"
import { ListChecksIcon, XIcon } from "lucide-react"
import { useMemo } from "react"

import { Button } from "@/components/ui/button"
import { Link } from "@/components/ui/link"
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
  const { i18n } = useDataLayer()
  return useMemo(() => new Map(jobs.map((job) => [job.id, job.label(i18n)])), [jobs, i18n])
}

function RunRow({ run, label, job }: { run: JobRun; label: string; job: AnyJob | undefined }) {
  const { labels, locale } = useDataLayer()
  const errorText = useErrorText()
  const { work } = labels
  const total = run.progress?.total
  const going = !isFinished(run)
  const percent = total === undefined || total === 0 ? null : ((run.progress?.done ?? 0) / total) * 100
  const status =
    going && total !== undefined ? work.jobProgress(run.progress?.done ?? 0, total, locale) : work.jobStates[run.state]
  return (
    <li data-slot="nav-jobs-run" data-state={run.state} className="flex flex-col gap-inline">
      <Progress value={going ? percent : 100} tone={toneOf(run.state)} getValueLabel={() => status}>
        <ProgressLabel className="min-w-0 truncate">{label}</ProgressLabel>
        <ProgressValue formatValue={() => status} />
        <ProgressTrack />
      </Progress>
      {run.state === JobState.failed && run.error ? (
        <p className="text-body-sm text-destructive">{errorText(run.error)}</p>
      ) : run.message === undefined || !going ? null : (
        <p className="text-body-sm text-muted-foreground">{run.message}</p>
      )}
      <div className="flex flex-wrap items-center justify-end gap-items">
        {run.download === undefined ? null : (
          <Link href={run.download} download fast={false} variant="standalone" className="text-body-sm">
            {work.download(label)}
          </Link>
        )}
        {going && job?.canCancel(run.key) === true ? (
          <Button variant="ghost" size="sm" onClick={() => void job.cancel(run.key)}>
            {work.cancelJob(label)}
          </Button>
        ) : null}
        {going ? null : (
          <Button variant="ghost" size="sm" onClick={() => job?.dismiss(run.key)}>
            <XIcon />
            {work.dismissJob(label)}
          </Button>
        )}
      </div>
    </li>
  )
}

/**
 * The runs of App SDK jobs (`defineJob`) with their progress, cancel and download, in a popover from an icon
 * button: an export, a bulk recompute, a report. Runs a reload left are picked up again, and one that ends shows a
 * toast. Agents cancel or dismiss a run by its label through the `nav-jobs` group.
 */
function NavJobs({ jobs, notify = true, className }: NavJobsProps) {
  const { labels, session, errors } = useDataLayer()
  const errorText = useErrorText()
  const names = useJobLabels(jobs)
  const { work } = labels
  const runs = useJobs(jobs, {
    onSettled(run, job) {
      if (!notify) return
      const label = names.get(job.id) ?? job.id
      if (run.state === JobState.done) toast.success(work.jobDone(label))
      if (run.state === JobState.failed)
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
    runs: () => runs.map((run) => ({ value: run.key, label: `${labelOf(run)}: ${work.jobStates[run.state]}` })),
    refuseCancel(wanted) {
      const run = find(wanted)
      return run && jobOf(run)?.canCancel(run.key) === true ? undefined : work.cantCancel
    },
    cancel: async (wanted) => {
      const run = find(wanted)
      if (run) await jobOf(run)?.cancel(run.key, { session, errors })
    },
    refuseDismiss(wanted) {
      const run = find(wanted)
      return run && isFinished(run) ? undefined : work.jobStates[run?.state ?? JobState.running]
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
          data-slot="nav-jobs-trigger"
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
        <PopoverContent data-slot="nav-jobs" className="w-80">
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
      <JobsRoot handle={handle} aria-label={work.jobs} data-slot="nav-jobs-agent" className="sr-only" />
    </>
  )
}

export { NavJobs }
export type { NavJobsProps }
