import { defineBoard, defineResource, defineValues, memoryService } from "@eskais/app-sdk"
import { z } from "zod"

import { ResourceBoard } from "@/components/ui/resource-board"

import { Backoffice } from "./app-sdk-backoffice"

const Stage = { todo: "todo", doing: "doing", done: "done" } as const

const stages = defineValues(Stage, {
  labels: { todo: "To do", doing: "Doing", done: "Done" },
  tones: { doing: "info", done: "success" },
})

const task = z.object({
  id: z.number(),
  title: z.string().min(1).meta({ title: "Title" }),
  stage: z.enum(Stage).meta({ title: "Stage" }),
  owner: z.string().meta({ title: "Owner" }),
})

const tasks = defineResource<z.infer<typeof task>>()({
  key: "docs-board-tasks",
  label: { one: "Task", other: "Tasks" },
  schema: task,
  service: memoryService(task, {
    rows: [
      { id: 1, title: "Sketch the onboarding", stage: "todo", owner: "Ana" },
      { id: 2, title: "Price the new plan", stage: "todo", owner: "Leo" },
      { id: 3, title: "Rewrite the invoice email", stage: "doing", owner: "Mia" },
      { id: 4, title: "Audit the search index", stage: "todo", owner: "Ana" },
      { id: 5, title: "Move billing to the new API", stage: "doing", owner: "Leo" },
      { id: 6, title: "Archive last year's reports", stage: "done", owner: "Mia" },
    ],
  }),
  title: (row) => row.title,
  columns: [{ key: "title" }, { key: "stage", values: stages }, { key: "owner" }],
})

const taskBoard = defineBoard(tasks, {
  groupBy: "stage",
  card: ["owner"],
  wipLimits: { doing: 2 },
  move: { allowed: { done: [] } },
})

export default function ResourceBoardDemo() {
  return <Backoffice>{() => <ResourceBoard board={taskBoard} className="h-96 w-full" />}</Backoffice>
}
