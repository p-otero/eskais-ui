import { defineAction, defineResource, FieldKind, memoryRouter, memoryService } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { createAgent } from "@ui-sdk/react/agent"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test } from "vitest"
import { z } from "zod"

import { ActionForm } from "@/components/ui/resource-action-form"
import { ResourceForm } from "@/components/ui/resource-form"
import { spanish } from "../packages/app-sdk/test/fixtures/locales"

const agent = createAgent()

afterEach(cleanup)

const task = z.object({
  id: z.number(),
  title: z.string().min(1).meta({ title: "Título" }),
  assigneeId: z.number().nullable().meta({ title: "Responsable" }),
  priority: z.number().int().meta({ title: "Prioridad" }),
})
type Task = z.infer<typeof task>

const people = [
  { value: "7", label: "Ana" },
  { value: "12", label: "Bea" },
]
const levels = [
  { value: "1", label: "Alta" },
  { value: "2", label: "Baja" },
]

function board() {
  const service = memoryService(task, { rows: [{ id: 1, title: "Revisar", assigneeId: 7, priority: 2 }] })
  const tasks = defineResource<Task>()({
    key: "tasks",
    schema: task,
    service,
    title: (row) => row.title,
    fields: [
      { key: "title" },
      { key: "assigneeId", as: FieldKind.select, options: people },
      { key: "priority", as: FieldKind.radio, options: levels },
    ],
  })
  return { service, tasks }
}

function Layer({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer client={client} router={memoryRouter("/tasks/1/edit")} locale={spanish}>
      {children}
    </DataLayer>
  )
}

describe("a select or radio over numbers", () => {
  test("shows the record's number as chosen and saves the chosen option as a number", async () => {
    const { service, tasks } = board()
    render(
      <Layer>
        <ResourceForm resource={tasks} id={1} draft={false} />
      </Layer>,
    )
    const low = await screen.findByRole("radio", { name: "Baja" })
    expect(low.getAttribute("aria-checked")).toBe("true")
    fireEvent.click(screen.getByRole("radio", { name: "Alta" }))
    const result = await agent.act({ steps: [{ ref: "Responsable", action: "setValue", args: ["Bea"] }] })
    expect(result.ok, result.error?.message).toBe(true)
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }))
    await waitFor(() => expect(service.rows()[0]).toMatchObject({ assigneeId: 12, priority: 1 }))
  })

  test("an action's input gets the number too", async () => {
    const sent: unknown[] = []
    const assign = defineAction<unknown, { assigneeId: number }>({
      id: "tasks.assign",
      label: "Asignar",
      input: z.object({ assigneeId: z.number().meta({ title: "Responsable" }) }),
      fields: { assigneeId: { as: FieldKind.radio, options: people } },
      run: (_target, input) => {
        sent.push(input)
        return Promise.resolve()
      },
    })
    render(
      <Layer>
        <ActionForm action={assign} defaults={{ assigneeId: null }} />
      </Layer>,
    )
    fireEvent.click(await screen.findByRole("radio", { name: "Ana" }))
    fireEvent.click(screen.getByRole("button", { name: "Asignar" }))
    await waitFor(() => expect(sent).toEqual([{ assigneeId: 7 }]))
  })
})

describe("a multiple choice over numbers", () => {
  const ticket = z.object({
    id: z.number(),
    watcherIds: z.array(z.number()).meta({ title: "Seguidores" }),
    levelIds: z.array(z.number().int()).meta({ title: "Niveles" }),
  })
  type Ticket = z.infer<typeof ticket>

  function desk() {
    const service = memoryService(ticket, { rows: [{ id: 1, watcherIds: [7], levelIds: [2] }] })
    const tickets = defineResource<Ticket>()({
      key: "tickets",
      schema: ticket,
      service,
      title: (row) => String(row.id),
      fields: [
        { key: "watcherIds", as: FieldKind.select, options: people },
        { key: "levelIds", as: FieldKind.checkbox, options: levels },
      ],
    })
    return { service, tickets }
  }

  test("a multi-select and a checkbox group show the record's numbers and save numbers", async () => {
    const { service, tickets } = desk()
    render(
      <Layer>
        <ResourceForm resource={tickets} id={1} draft={false} />
      </Layer>,
    )
    const low = await screen.findByRole("checkbox", { name: "Baja" })
    expect(low.getAttribute("aria-checked")).toBe("true")
    fireEvent.click(screen.getByRole("checkbox", { name: "Alta" }))
    const result = await agent.act({ steps: [{ ref: "Seguidores", action: "setValue", args: [["Ana", "Bea"]] }] })
    expect(result.ok, result.error?.message).toBe(true)
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }))
    await waitFor(() => expect(service.rows()[0]).toMatchObject({ watcherIds: [7, 12], levelIds: [1, 2] }))
  })

  test("an action's input gets the numbers too", async () => {
    const sent: unknown[] = []
    const notify = defineAction<unknown, { levelIds: number[] }>({
      id: "tickets.notify",
      label: "Avisar",
      input: z.object({ levelIds: z.array(z.number()).meta({ title: "Niveles" }) }),
      fields: { levelIds: { as: FieldKind.checkbox, options: levels } },
      run: (_target, input) => {
        sent.push(input)
        return Promise.resolve()
      },
    })
    render(
      <Layer>
        <ActionForm action={notify} defaults={{ levelIds: [] }} />
      </Layer>,
    )
    fireEvent.click(await screen.findByRole("checkbox", { name: "Baja" }))
    fireEvent.click(screen.getByRole("button", { name: "Avisar" }))
    await waitFor(() => expect(sent).toEqual([{ levelIds: [2] }]))
  })
})
