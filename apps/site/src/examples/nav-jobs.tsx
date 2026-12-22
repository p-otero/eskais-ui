import { defineJob, JobState, type JobStatus } from "@eskais/app-sdk/live"
import { memoryPreferences } from "@eskais/app-sdk/settings"
import { useJob } from "@eskais/app-sdk/live/react"
import { DownloadIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { NavJobs } from "@/components/ui/nav-jobs"

import { Backoffice } from "./app-sdk-backoffice"

const total = 300
const started = new Map<string, number>()
const cancelled = new Set<string>()

function statusOf(id: string): JobStatus<undefined> {
  if (cancelled.has(id)) return { state: JobState.cancelled }
  const done = Math.min(total, Math.round(((Date.now() - (started.get(id) ?? Date.now())) / 6000) * total))
  if (done >= total) return { state: JobState.done, download: "data:text/csv,name%0AAcme" }
  return { state: JobState.running, progress: { done, total } }
}

const exportCustomers = defineJob({
  id: "customers.export",
  label: "Export customers",
  start: () => {
    const id = crypto.randomUUID()
    started.set(id, Date.now())
    return Promise.resolve(id)
  },
  status: (id) => Promise.resolve(statusOf(id)),
  cancel: (id) => {
    cancelled.add(id)
    return Promise.resolve()
  },
  poll: { interval: 500, backoff: 1 },
  store: memoryPreferences(),
})

const jobs = [exportCustomers]

function ExportButton() {
  const job = useJob(exportCustomers)
  return (
    <Button variant="outline" onClick={() => void job.start()}>
      <DownloadIcon />
      Export customers
    </Button>
  )
}

export default function NavJobsDemo() {
  return (
    <Backoffice>
      {() => (
        <div className="flex items-center gap-items">
          <ExportButton />
          <NavJobs jobs={jobs} />
        </div>
      )}
    </Backoffice>
  )
}
