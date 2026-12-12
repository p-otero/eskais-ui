import { defineBoard, defineResource, memoryService } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { useState } from "react"
import { z } from "zod"

import { ResourceBoard } from "@/components/ui/resource-board"
import { createDataClient } from "@/components/ui/server-data"

const Stage = { todo: "todo", doing: "doing", review: "review", done: "done" } as const
const stages = Object.values(Stage)
const owners = ["Ana", "Leo", "Mia", "Teo"] as const

const card = z.object({
  id: z.number(),
  title: z.string(),
  stage: z.enum(Stage),
  owner: z.enum(owners),
  due: z.iso.date(),
})
type Card = z.infer<typeof card>

const cards = defineResource<Card>()({
  key: "perf-cards",
  label: { one: "Card", other: "Cards" },
  schema: card,
  service: memoryService(card, {
    rows: Array.from({ length: 200 }, (_, index): Card => ({
      id: index + 1,
      title: `Card ${String(index + 1)}`,
      stage: stages[index % stages.length] ?? Stage.todo,
      owner: owners[(index >> 2) % owners.length] ?? "Ana",
      due: `2026-12-${String((index % 28) + 1).padStart(2, "0")}`,
    })),
  }),
  title: (row) => row.title,
  columns: [{ key: "title" }, { key: "stage" }, { key: "owner" }, { key: "due" }],
  filters: [{ key: "stage" }, { key: "owner" }],
})

const board = defineBoard(cards, { groupBy: "stage", card: ["owner", "due"] })

function ResourceBoardScenario() {
  const [client] = useState(createDataClient)
  return (
    <DataLayer client={client}>
      <ResourceBoard board={board} />
    </DataLayer>
  )
}

export { ResourceBoardScenario }
