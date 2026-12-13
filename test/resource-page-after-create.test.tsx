import { defineResource, memoryRouter, memoryService } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test, vi } from "vitest"
import { z } from "zod"

import { AfterCreate, ResourcePage } from "@/components/ui/resource-page"
import { spanish } from "../packages/app-sdk/test/fixtures/locales"

afterEach(cleanup)

const project = z.object({ id: z.number(), name: z.string().min(1).meta({ title: "Nombre" }) })
type Project = z.infer<typeof project>

function setup(path = "/projects") {
  const service = memoryService(project, { rows: [{ id: 1, name: "Atlas" }] })
  const projects = defineResource<Project>()({
    key: "projects",
    label: { one: "Proyecto", other: "Proyectos" },
    schema: project,
    service,
    title: (row) => row.name,
    fields: [{ key: "name" }],
  })
  const router = memoryRouter(path)
  function Layer({ children }: { children: ReactNode }) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    return (
      <DataLayer client={client} router={router} locale={spanish}>
        {children}
      </DataLayer>
    )
  }
  return { service, projects, router, Layer }
}

async function createFromDialog(name: string) {
  fireEvent.click(await screen.findByRole("button", { name: /Nuevo proyecto/u }))
  const dialog = await screen.findByRole("dialog")
  fireEvent.input(within(dialog).getByRole("textbox", { name: "Nombre" }), { target: { value: name } })
  fireEvent.click(within(dialog).getByRole("button", { name: "Guardar" }))
}

describe("ResourcePage after a create", () => {
  test("AfterCreate.detail opens the new record's page and onCreated gets the row", async () => {
    const { service, projects, router, Layer } = setup()
    const onCreated = vi.fn()
    render(
      <Layer>
        <ResourcePage resource={projects} afterCreate={AfterCreate.detail} onCreated={onCreated} />
      </Layer>,
    )
    await createFromDialog("Boreal")
    await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1))
    const row = service.rows().find((entry) => entry.name === "Boreal")!
    expect(onCreated).toHaveBeenCalledWith(expect.objectContaining({ id: row.id, name: "Boreal" }))
    expect(router.location().pathname).toBe(projects.paths.detail(row.id))
  })

  test("by default a create on its own page goes back to the list", async () => {
    const { projects, router, Layer } = setup("/projects/new")
    render(
      <Layer>
        <ResourcePage resource={projects} />
      </Layer>,
    )
    fireEvent.input(await screen.findByRole("textbox", { name: "Nombre" }), { target: { value: "Boreal" } })
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }))
    await waitFor(() => expect(router.location().pathname).toBe(projects.paths.list()))
  })
})
