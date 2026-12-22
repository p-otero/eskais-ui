import { JobState } from "../core/constants.ts"
import type { WorkLabels } from "../core/data-labels.ts"
import { workEn } from "./catalog-en-parts.ts"
import { defineLabels, type LabelsOf } from "./define-labels.ts"
import type { MessageValues } from "./format.ts"

/** `WorkLabels` in a locale; `useLabels(workLabelsOf)` reads it in the layer's. */
export const workLabelsOf: LabelsOf<WorkLabels> = /* @__PURE__ */ defineLabels({ work: workEn }, ({ t }) => {
  const w = (key: string, values?: MessageValues) => t(`work.${key}`, values)
  const state = (value: JobState) => w(`jobStates.${value}`)
  return {
    pollTimedOut: w("pollTimedOut"),
    liveReconnecting: w("liveReconnecting"),
    jobs: w("jobs"),
    jobsRunning: (count) => w("jobsRunning", { count }),
    noJobs: w("noJobs"),
    jobStates: {
      [JobState.queued]: state(JobState.queued),
      [JobState.running]: state(JobState.running),
      [JobState.done]: state(JobState.done),
      [JobState.failed]: state(JobState.failed),
      [JobState.cancelled]: state(JobState.cancelled),
    },
    jobProgress: (done, total) => w("jobProgress", { done, total }),
    cancelJob: (label) => w("cancelJob", { label }),
    dismissJob: (label) => w("dismissJob", { label }),
    download: (label) => w("download", { label }),
    jobDone: (label) => w("jobDone", { label }),
    jobFailed: (label) => w("jobFailed", { label }),
    cantCancel: w("cantCancel"),
    availableIn: (seconds) => w("availableIn", { seconds }),
  }
})
