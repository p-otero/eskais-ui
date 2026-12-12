import { useState } from "react"

import { addDays } from "@/components/ui/day-schedule-time"
import { ScheduleGantt, type GanttResource, type GanttTask } from "@/components/ui/schedule-gantt"

const first = "2026-12-07"
const params = new URLSearchParams(location.search)
const today = params.get("today") ?? "2026-12-12"
const dir = params.get("dir") ?? undefined
const crew: GanttResource[] = Array.from({ length: 600 }, (_, at) => ({
  id: `crew-${String(at)}`,
  label: `Crew ${String(at)}`,
}))

const work: GanttTask[] = crew.flatMap(({ id }, at): GanttTask[] => {
  if (at % 7 === 6) return []
  const start = addDays(first, at % 20)
  const job: GanttTask = {
    id: `job-${String(at)}`,
    title: `Job ${String(at)}`,
    resource: id,
    start,
    end: addDays(start, 3),
  }
  if (at % 5 !== 0) return [job]
  return [
    job,
    {
      ...job,
      id: `extra-${String(at)}`,
      title: `Extra ${String(at)}`,
      start: addDays(start, 2),
      end: addDays(start, 6),
    },
  ]
})

function ScheduleGanttCheck() {
  const [tasks, setTasks] = useState(work)
  return (
    <main dir={dir} className="flex flex-col gap-group p-inset-surface">
      <h1 className="text-title">Schedule gantt</h1>
      <ScheduleGantt
        label="Season plan"
        resources={crew}
        tasks={tasks}
        start={first}
        days={42}
        today={today}
        locale="en-US"
        onTaskChange={(change) => {
          setTasks((list) => list.map((task) => (task.id === change.task.id ? { ...task, ...change } : task)))
        }}
      />
    </main>
  )
}

export { ScheduleGanttCheck }
