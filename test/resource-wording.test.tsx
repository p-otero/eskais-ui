import en from "@eskais/app-sdk/locales/en.json"
import es from "@eskais/app-sdk/locales/es.json"
import {
  ConflictMode,
  defineAction,
  defineLocale,
  defineResource,
  memoryRouter,
  memoryService,
  type Locale,
} from "@eskais/app-sdk"
import { dataLabelsOf, editConflictLabelsOf } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test } from "vitest"
import { z } from "zod"

import { NavDialogs } from "@/components/ui/nav-dialogs"
import { NavForbidden, NavNotFound } from "@/components/ui/nav-screen"
import { ResourceActionButton } from "@/components/ui/resource-actions"
import { ResourceDetail } from "@/components/ui/resource-detail"
import { ResourceForm } from "@/components/ui/resource-form"
import { data, text } from "@/components/ui/fields"

afterEach(cleanup)

const task = z.object({ id: z.number(), name: z.string().min(1) })
const english = defineLocale("en", {
  base: en,
  messages: {
    resources: {
      tasks: {
        one: "task",
        other: "tasks",
        notFound: "Task not found.",
        confirmRemove: "Delete task?",
        confirmRemoveDescription: "Its comments go with it.",
        editConflict: {
          changed: "Someone else saved this task first.",
          changedDescription: "Reload to see their version.",
        },
      },
    },
  },
})

function board() {
  const service = memoryService(task, { rows: [{ id: 1, name: "Write the brief" }], versioned: true })
  const tasks = defineResource("tasks", {
    one: "task",
    other: "tasks",
    service,
    title: (row) => row.name,
    fields: {
      id: data(z.number()),
      name: text({ label: "Name", required: true }),
    },
    concurrency: { version: (row) => service.versionOf?.(row), mode: ConflictMode.alert },
  })
  return { service, tasks }
}

function Layer({
  children,
  locale = english,
  path = "/tasks/1",
}: {
  children: ReactNode
  locale?: Locale
  path?: string
}) {
  return (
    <DataLayer client={new QueryClient()} router={memoryRouter(path)} locale={locale}>
      {children}
      <NavDialogs />
    </DataLayer>
  )
}

describe("a resource's own words under resources.<key>", () => {
  test("the labels of a resource read its catalog first, with the same values, and leave the rest alone", () => {
    const labels = dataLabelsOf(english, undefined, "tasks")
    expect(labels.notFound("task")).toBe("Task not found.")
    expect(labels.confirmRemove("Write the brief")).toBe("Delete task?")
    expect(editConflictLabelsOf(english, undefined, "tasks").changed("task")).toBe(
      "Someone else saved this task first.",
    )
    expect(labels.save).toBe("Save")
    expect(dataLabelsOf(english).notFound("task")).toBe("This task doesn't exist.")
    expect(dataLabelsOf(english, undefined, "projects").notFound("project")).toBe("This project doesn't exist.")
  })

  test("ResourceDetail words its delete confirmation and a missing record with the resource's sentences", async () => {
    const user = userEvent.setup({ delay: null, pointerEventsCheck: 0 })
    const { tasks } = board()
    render(
      <Layer>
        <ResourceDetail resource={tasks} id={1} history={false} />
      </Layer>,
    )
    await user.click(await screen.findByRole("button", { name: "Delete" }))
    const dialog = await screen.findByRole("alertdialog", { name: "Delete task?" })
    expect(within(dialog).getByText("Its comments go with it.")).toBeTruthy()
    cleanup()
    render(
      <Layer path="/tasks/9">
        <ResourceDetail resource={tasks} id={9} history={false} />
      </Layer>,
    )
    expect(await screen.findByText("Task not found.")).toBeTruthy()
  })

  test("a stale save's alert takes the resource's sentences", async () => {
    const { service, tasks } = board()
    render(
      <Layer path="/tasks/1/edit">
        <ResourceForm resource={tasks} id={1} draft={false} />
      </Layer>,
    )
    const name = await screen.findByRole("textbox", { name: "Name" })
    await service.update(1, { name: "Brief" }, { signal: new AbortController().signal })
    fireEvent.input(name, { target: { value: "Write the plan" } })
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }))
    const title = await screen.findByText("Someone else saved this task first.")
    const alert = title.closest<HTMLElement>('[role="alert"]')
    expect(alert).not.toBeNull()
    expect(within(alert!).getByText("Reload to see their version.")).toBeTruthy()
  })
})

describe("page states", () => {
  test("NavNotFound and NavForbidden take a title and a description, and a record's wording from its resource", () => {
    const { tasks } = board()
    render(
      <Layer>
        <NavNotFound />
        <NavNotFound headingLevel={2} title="Nothing here" description="Go back to the board." />
        <NavNotFound headingLevel={2} resource={tasks} />
        <NavForbidden headingLevel={2} />
        <NavForbidden headingLevel={2} title="Managers only." reason="Ask a manager for access." />
      </Layer>,
    )
    expect(screen.getByRole("heading", { level: 1, name: "Page not found" })).toBeTruthy()
    expect(screen.getByRole("heading", { level: 2, name: "Nothing here" })).toBeTruthy()
    expect(screen.getByText("Go back to the board.")).toBeTruthy()
    expect(screen.getByRole("heading", { level: 2, name: "Task not found." })).toBeTruthy()
    expect(screen.getByRole("heading", { level: 2, name: "You don't have access to this page." })).toBeTruthy()
    expect(screen.getByRole("heading", { level: 2, name: "Managers only." })).toBeTruthy()
    expect(screen.getByText("Ask a manager for access.")).toBeTruthy()
  })

  test("the Spanish page states end their sentences too", () => {
    const { tasks } = board()
    render(
      <Layer
        locale={defineLocale("es", { base: es, messages: { resources: { tasks: { one: "tarea", gender: "f" } } } })}
      >
        <NavForbidden />
        <NavNotFound headingLevel={2} resource={tasks} />
      </Layer>,
    )
    expect(screen.getByRole("heading", { level: 1, name: "No tienes acceso a esta página." })).toBeTruthy()
    expect(screen.getByRole("heading", { level: 2, name: "Esta tarea no existe." })).toBeTruthy()
  })
})

test("an action's confirmation names its own cancel button", async () => {
  const user = userEvent.setup({ delay: null, pointerEventsCheck: 0 })
  const cancelOrder = defineAction(z.object({ id: z.number() }), {
    id: "orders.cancel",
    label: "Cancel order",
    confirm: {
      tone: "destructive",
      title: "Cancel this order?",
      confirmLabel: "Cancel order",
      cancelLabel: "Keep order",
    },
    run: () => Promise.resolve(),
  })
  render(
    <Layer path="/orders/1">
      <ResourceActionButton action={cancelOrder} on={{ id: 1 }} />
    </Layer>,
  )
  await user.click(screen.getByRole("button", { name: "Cancel order" }))
  const dialog = await screen.findByRole("alertdialog", { name: "Cancel this order?" })
  expect(within(dialog).getByRole("button", { name: "Keep order" })).toBeTruthy()
  expect(within(dialog).queryByRole("button", { name: "Cancel" })).toBeNull()
})
