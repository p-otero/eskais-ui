import { useState } from "react"

import { ScheduleGantt, type GanttResource, type GanttTask } from "@/components/ui/schedule-gantt"

const team: GanttResource[] = [
  { id: "noor", label: "Noor Haddad", description: "Editorial" },
  { id: "sam", label: "Sam Achebe", description: "Illustration" },
  { id: "ivo", label: "Ivo Petrov", description: "Layout" },
]

const plan: GanttTask[] = [
  { id: "outline", title: "Outline", resource: "noor", start: "2026-12-07", end: "2026-12-08" },
  { id: "draft", title: "First draft", resource: "noor", start: "2026-12-09", end: "2026-12-15" },
  { id: "sketches", title: "Sketches", resource: "sam", start: "2026-12-08", end: "2026-12-11", tone: "violet" },
  { id: "spreads", title: "Spreads", resource: "ivo", start: "2026-12-14", end: "2026-12-18", tone: "success" },
  {
    id: "print",
    title: "To print",
    resource: "ivo",
    start: "2026-12-19",
    end: "2026-12-19",
    tone: "warning",
    locked: true,
  },
]

export default function ScheduleGanttDemo() {
  const [tasks, setTasks] = useState(plan)
  return (
    <ScheduleGantt
      label="Issue plan"
      resources={team}
      tasks={tasks}
      start="2026-12-07"
      days={14}
      today="2026-12-10"
      locale="en-US"
      onTaskChange={(change) => {
        setTasks((list) => list.map((task) => (task.id === change.task.id ? { ...task, ...change } : task)))
      }}
      className="w-full"
    />
  )
}
