import { ColumnKind, defineBoard, defineResource, defineValues, memoryService } from "@eskais/app-sdk"
import { z } from "zod"

import { ResourceBoard } from "@/components/ui/resource-board"

import { Backoffice } from "./app-sdk-backoffice"

const Stage = { todo: "todo", doing: "doing", blocked: "blocked", done: "done" } as const

const stages = defineValues(Stage, {
  labels: { todo: "To do", doing: "Doing", blocked: "Blocked", done: "Done" },
  tones: { doing: "info", blocked: "warning", done: "success" },
})

const task = z.object({
  id: z.number(),
  title: z.string().min(1).meta({ title: "Title" }),
  stage: z.enum(Stage).meta({ title: "Stage" }),
  owner: z.string().meta({ title: "Owner" }),
  cost: z.number().meta({ title: "Cost" }),
  blockedBy: z.string().optional(),
})

const tasks = defineResource<z.infer<typeof task>>()({
  key: "docs-board-tasks",
  label: { one: "Task", other: "Tasks" },
  schema: task,
  service: memoryService(task, {
    rows: [
      { id: 1, title: "Sketch the onboarding", stage: "todo", owner: "Ana", cost: 1200 },
      { id: 2, title: "Price the new plan", stage: "todo", owner: "Leo", cost: 800 },
      { id: 3, title: "Rewrite the invoice email", stage: "doing", owner: "Mia", cost: 350 },
      { id: 4, title: "Audit the search index", stage: "todo", owner: "Ana", cost: 2400 },
      { id: 5, title: "Move billing to the new API", stage: "doing", owner: "Leo", cost: 6000 },
      { id: 6, title: "Archive last year's reports", stage: "done", owner: "Mia", cost: 150 },
    ],
  }),
  title: (row) => row.title,
  columns: [
    { key: "title" },
    { key: "stage", values: stages },
    { key: "owner" },
    { key: "cost", as: ColumnKind.currency },
  ],
})

const taskBoard = defineBoard(tasks, {
  groupBy: "stage",
  card: ["owner"],
  total: "cost",
  wipLimits: { doing: 3 },
  move: {
    allowed: { done: [] },
    into: {
      blocked: {
        label: "Mark as blocked",
        input: z.object({ blockedBy: z.string().min(3).meta({ title: "What is it waiting for?" }) }),
      },
    },
  },
})

export default function ResourceBoardDemo() {
  return <Backoffice>{() => <ResourceBoard board={taskBoard} moveMenu className="h-96 w-full" />}</Backoffice>
}
