import { defineResource, memoryRouter, memoryService } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test, vi } from "vitest"
import { z } from "zod"

import { data, text } from "@/components/ui/fields"
import { AfterCreate, ResourcePage } from "@/components/ui/resource-page"
import { ResourceScreen } from "@/components/ui/resource-screen"
import { spanish } from "../packages/app-sdk/test/fixtures/locales"

afterEach(cleanup)

const project = z.object({ id: z.number(), name: z.string().min(1) })
function setup(path = "/projects", can: { get?: () => boolean } = {}) {
  const service = memoryService(project, { rows: [{ id: 1, name: "Atlas" }] })
  const projects = defineResource("projects", {
    one: "Proyecto",
    other: "Proyectos",
    service,
    title: (row) => row.name,
    fields: {
      id: data(z.number()),
      name: text({ label: "Nombre", required: true }),
    },
    can,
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
  fireEvent.click(within(dialog).getByRole("button", { name: "Crear proyecto" }))
}

async function createFromPage(name: string) {
  fireEvent.input(await screen.findByRole("textbox", { name: "Nombre" }), { target: { value: name } })
  fireEvent.click(screen.getByRole("button", { name: "Crear proyecto" }))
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

  test("a create opens the new record, from the dialog, from its own page and from ResourceScreen", async () => {
    const dialog = setup()
    render(
      <dialog.Layer>
        <ResourcePage resource={dialog.projects} />
      </dialog.Layer>,
    )
    await createFromDialog("Boreal")
    await waitFor(() => expect(dialog.router.location().pathname).toBe("/projects/2"))
    for (const Screen of [ResourcePage, ResourceScreen]) {
      cleanup()
      const { projects, router, Layer } = setup("/projects/new")
      render(
        <Layer>
          <Screen resource={projects} />
        </Layer>,
      )
      await createFromPage("Boreal")
      await waitFor(() => expect(router.location().pathname).toBe("/projects/2"))
    }
  })

  test("a create goes back to the list when the record has no page to open", async () => {
    const noPage = setup("/projects/new")
    render(
      <noPage.Layer>
        <ResourcePage resource={noPage.projects} detail={false} />
      </noPage.Layer>,
    )
    await createFromPage("Boreal")
    await waitFor(() => expect(noPage.router.location().pathname).toBe("/projects"))
    for (const Screen of [ResourcePage, ResourceScreen]) {
      cleanup()
      const { projects, router, Layer } = setup("/projects/new", { get: () => false })
      render(
        <Layer>
          <Screen resource={projects} />
        </Layer>,
      )
      await createFromPage("Boreal")
      await waitFor(() => expect(router.location().pathname).toBe("/projects"))
    }
  })
})
