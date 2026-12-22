import { defineResource, defineValues, memoryRouter, memoryService, type ColumnDef } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, render, screen, waitFor, within } from "@testing-library/react"
import { createAgent } from "@ui-sdk/react/agent"
import { afterEach, describe, expect, test } from "vitest"
import { z } from "zod"

import { InlineEdit } from "@/components/ui/inline-edit"
import { ResourceTable } from "@/components/ui/resource-table"
import { data, text, choice } from "@/components/ui/fields"

afterEach(cleanup)

const agent = createAgent()

const Status = { open: "open", blocked: "blocked" } as const
const task = z.object({ id: z.number(), title: z.string(), status: z.enum(Status), note: z.string() })
type Task = z.infer<typeof task>

const columns: ColumnDef<Task>[] = [
  { key: "title" },
  { key: "status", editable: true },
  { key: "note", editable: true },
]

async function setup() {
  const service = memoryService(task, {
    rows: [
      { id: 1, title: "Ship it", status: Status.blocked, note: "waiting" },
      { id: 2, title: "Write docs", status: Status.blocked, note: "waiting" },
    ],
  })
  const tasks = defineResource("named-cell-tasks", {
    one: "Task",
    other: "Tasks",
    service,
    title: (row) => row.title,
    fields: {
      id: data(z.number()),
      title: text({ readOnly: true }),
      status: choice(defineValues({ open: "Open", blocked: "Blocked" }), { required: true }),
      note: text(),
    },
  })
  render(
    <DataLayer
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      router={memoryRouter("/")}
      user={{ id: 1 }}
      locale="en"
    >
      <ResourceTable resource={tasks} columns={columns} rowActions={false} />
    </DataLayer>,
  )
  const table = await screen.findByRole("table", { name: "Tasks" })
  await within(table).findByRole("button", { name: "Status, Ship it Blocked" })
  return { table, stored: (id: number) => service.get(id, { signal: new AbortController().signal }) }
}

const labelled = (prefix: string) => agent.snapshot().filter((item) => item.label?.startsWith(prefix) === true)

describe("ResourceTable editable cells", () => {
  test("every editable cell is named by its column and its row, and shows only its value", async () => {
    const { table } = await setup()
    for (const row of ["Ship it", "Write docs"]) {
      const status = within(table).getByRole("button", { name: `Status, ${row} Blocked` })
      const note = within(table).getByRole("button", { name: `Note, ${row} waiting` })
      expect(status.textContent).toBe("Blocked")
      expect(note.textContent).toBe("waiting")
    }
  })

  test("an agent finds a cell by its column and row, and edits it there", async () => {
    const { stored } = await setup()
    expect(labelled("Status, ").map((item) => item.label)).toEqual([
      "Status, Ship it Blocked",
      "Status, Write docs Blocked",
    ])
    const [note] = labelled("Note, Write docs")
    if (!note) throw new Error("No note cell for Write docs.")
    const result = await agent.act({ steps: [{ ref: note.ref, action: "rename", args: ["ready"] }] })
    expect(result.ok).toBe(true)
    await waitFor(async () => expect((await stored(2)).note).toBe("ready"))
    expect((await stored(1)).note).toBe("waiting")
  })

  test("an InlineEdit on its own keeps its text as the button's name", () => {
    render(<InlineEdit label="Board name" defaultValue="Roadmap" />)
    expect(screen.getByRole("button", { name: "Roadmap" })).toBeTruthy()
    expect(screen.getByRole("group", { name: "Board name" })).toBeTruthy()
  })
})
