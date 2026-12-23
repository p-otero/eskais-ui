import { defineResource, defineValues, memoryService } from "@eskais/app-sdk"
import { defineBoard } from "@eskais/app-sdk/features"
import { z } from "zod"

import { choice, money, number, text } from "@/components/ui/fields"
import { ResourceBoard } from "@/components/ui/resource-board"

import { Backoffice } from "./app-sdk-backoffice"

const stages = defineValues({
  todo: "To do",
  doing: { label: "Doing", tone: "info" },
  blocked: { label: "Blocked", tone: "warning" },
  done: { label: "Done", tone: "success" },
})

const task = z.object({
  id: z.number(),
  title: z.string().min(1),
  stage: z.enum(stages.values),
  owner: z.string(),
  cost: z.number(),
  blockedBy: z.string().optional(),
})

const tasks = defineResource<z.infer<typeof task>>()("docs-board-tasks", {
  one: "Task",
  other: "Tasks",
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
  fields: {
    id: number(),
    title: text({ label: "Title", required: true }),
    stage: choice(stages, { label: "Stage", required: true }),
    owner: text({ label: "Owner" }),
    cost: money({ label: "Cost", required: true }),
    blockedBy: text({ label: "Blocked by", column: false }),
  },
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
        input: { blockedBy: text({ label: "What is it waiting for?", required: true, minLength: 3 }) },
      },
    },
  },
})

export default function ResourceBoardDemo() {
  return <Backoffice>{() => <ResourceBoard board={taskBoard} moveMenu className="h-96 w-full" />}</Backoffice>
}
