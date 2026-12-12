"use client"

import { useQueryClient } from "@tanstack/react-query"
import { useCallback, useEffect, useEffectEvent, useMemo, useSyncExternalStore } from "react"

import { JobState } from "../../core/constants.ts"
import { isFinished, refreshesOf, type AnyJob, type Job, type JobRun } from "../../jobs/job.ts"
import type { Allowed } from "../../core/refusal.ts"
import { tenantOf } from "../../session/scope.ts"
import { useDataLayer } from "../data-layer.tsx"
import { invalidateResource } from "./use-resource.ts"

type RunsStore = { subscribe(listener: () => void): () => void; get(): readonly JobRun[] }

const noRuns: readonly JobRun[] = []

function runsOf(jobs: readonly AnyJob[]): RunsStore {
  let parts: readonly (readonly JobRun[])[] = []
  let merged = noRuns
  return {
    subscribe(listener) {
      const stops = jobs.map((job) => job.subscribe(listener))
      return () => {
        for (const stop of stops) stop()
      }
    },
    get() {
      const now = jobs.map((job): readonly JobRun[] => job.getSnapshot().runs)
      if (now.length === parts.length && now.every((runs, index) => runs === parts[index])) return merged
      parts = now
      merged = now.flat().toSorted((a, b) => a.startedAt - b.startedAt)
      return merged
    },
  }
}

export type UseJobsOptions = {
  /** Called once per run that ends while this component shows. */
  onSettled?: ((run: JobRun, job: AnyJob) => void) | undefined
}

/**
 * Oldest first, the session's tenant's runs only. A run that ends refreshes the job's `invalidates`. Empty on the
 * server and while hydrating.
 */
export function useJobs(jobs: readonly AnyJob[], options: UseJobsOptions = {}): readonly JobRun[] {
  const { session, errors } = useDataLayer()
  const client = useQueryClient()
  const store = useMemo(() => runsOf(jobs), [jobs])
  const all = useSyncExternalStore(store.subscribe, store.get, () => noRuns)
  const tenant = tenantOf(session)
  const runs = useMemo(() => all.filter((run) => run.tenant === tenant), [all, tenant])
  const settled = useEffectEvent((run: JobRun, job: AnyJob) => {
    if (run.status === JobState.done) for (const resource of refreshesOf(job)) void invalidateResource(client, resource)
    options.onSettled?.(run, job)
  })

  useEffect(() => {
    const seen = new Map<string, JobState>()
    const stops = jobs.map((job) => {
      const check = () => {
        for (const run of job.getSnapshot().runs) {
          if (run.tenant !== tenant) continue
          const before = seen.get(run.key)
          seen.set(run.key, run.status)
          if (isFinished(run) && before !== undefined && before !== run.status) settled(run, job)
        }
      }
      check()
      return job.subscribe(check)
    })
    for (const job of jobs) job.resume({ session, errors })
    return () => {
      for (const stop of stops) stop()
    }
  }, [jobs, session, errors, tenant])

  return runs
}

export type JobHandle<I, R> = {
  /** Oldest first. */
  runs: readonly JobRun<R>[]
  latest: JobRun<R> | undefined
  /** Resolves once the server gave the run's id. */
  start(input: I): Promise<JobRun<R>>
  /** Refuses with the catalog's `work.cantCancel`. */
  checkCancel(key: string): Allowed
  /** @deprecated Use `checkCancel`. */
  canCancel(key: string): boolean
  cancel(key: string): Promise<void>
  dismiss(key: string): void
}

export function useJob<I, R>(job: Job<I, R>, options: UseJobsOptions = {}): JobHandle<I, R> {
  const { session, errors, labels } = useDataLayer()
  const jobs = useMemo(() => [job], [job])
  const all = useJobs(jobs, options)
  // Workaround: `useJobs` merges the runs of jobs with any result; these are all this job's.
  const runs = all.filter((run): run is JobRun<R> => run.job === job.id)
  const start = useCallback((input: I) => job.start(input, { session, errors }), [job, session, errors])
  const cancel = useCallback((key: string) => job.cancel(key, { session, errors }), [job, session, errors])
  return {
    runs,
    latest: runs.at(-1),
    start,
    checkCancel: (key) => job.checkCancel(key, { notAllowed: labels.work.cantCancel }),
    canCancel: (key) => job.canCancel(key),
    cancel,
    dismiss: (key) => job.dismiss(key),
  }
}
