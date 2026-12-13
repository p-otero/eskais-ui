import { useState } from "react"

import { ScheduleGantt, type GanttResource, type GanttTask } from "@/components/ui/schedule-gantt"
import { addDays } from "@/components/ui/day-schedule-time"

const firstDay = "2026-12-07"

const crew: GanttResource[] = [
  { id: "mira", label: "Mira Solberg", description: "Product design" },
  { id: "dario", label: "Dario Ferrante", description: "Frontend" },
  { id: "uche", label: "Uche Nwosu", description: "Backend" },
  { id: "lena", label: "Lena Varga", description: "QA" },
  ...Array.from({ length: 36 }, (_, at) => ({ id: `crew-${String(at)}`, label: `Contractor ${String(at + 1)}` })),
]

const seed: GanttTask[] = [
  { id: "research", title: "Field research", resource: "mira", start: firstDay, end: addDays(firstDay, 3) },
  {
    id: "flows",
    title: "Checkout flows",
    resource: "mira",
    start: addDays(firstDay, 2),
    end: addDays(firstDay, 6),
    tone: "violet",
  },
  { id: "shell", title: "App shell", resource: "dario", start: addDays(firstDay, 1), end: addDays(firstDay, 5) },
  {
    id: "forms",
    title: "Payment forms",
    resource: "dario",
    start: addDays(firstDay, 7),
    end: addDays(firstDay, 11),
    tone: "success",
  },
  { id: "api", title: "Orders API", resource: "uche", start: firstDay, end: addDays(firstDay, 8) },
  {
    id: "freeze",
    title: "Code freeze",
    resource: "lena",
    start: addDays(firstDay, 12),
    end: addDays(firstDay, 12),
    tone: "warning",
    locked: true,
  },
  {
    id: "regression",
    title: "Regression pass",
    resource: "lena",
    start: addDays(firstDay, 13),
    end: addDays(firstDay, 17),
  },
  ...Array.from({ length: 36 }, (_, at) => ({
    id: `job-${String(at)}`,
    title: `Job ${String(at + 1)}`,
    resource: `crew-${String(at)}`,
    start: addDays(firstDay, at % 10),
    end: addDays(firstDay, (at % 10) + 2 + (at % 4)),
  })),
]

function ScheduleGanttDemo() {
  const [tasks, setTasks] = useState(seed)
  return (
    <ScheduleGantt
      label="Release plan"
      resources={crew}
      tasks={tasks}
      start={firstDay}
      days={28}
      today="2026-12-12"
      locale="en-US"
      onTaskChange={(change) => {
        setTasks((list) => list.map((task) => (task.id === change.task.id ? { ...task, ...change } : task)))
      }}
      className="w-full"
    />
  )
}

export { ScheduleGanttDemo }
