import { CreateMode } from "@eskais/app-sdk"
import { defineResource, memoryRouter, memoryService } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import { useState, type ReactNode } from "react"
import { afterEach, describe, expect, test } from "vitest"
import { z } from "zod"

import { data, text, relation } from "@/components/ui/fields"
import { ResourceCombobox } from "@/components/ui/resource-combobox"
import { ResourceForm } from "@/components/ui/resource-form"
import { parseActionRefusal } from "@/lib/action-refusal"
import { spanish } from "../packages/app-sdk/test/fixtures/locales"

const agent = createAgent()

afterEach(cleanup)

const tag = z.object({ id: z.number(), name: z.string().min(2) })
const note = z.object({ id: z.number(), title: z.string(), tagId: z.number().optional() })

function setup(readOnly = false) {
  const tagService = memoryService(tag, { rows: [{ id: 1, name: "Urgente" }] })
  const tags = defineResource("tags", {
    one: "Etiqueta",
    other: "Etiquetas",
    service: tagService,
    title: (row) => row.name,
    fields: {
      id: data(z.number()),
      name: text({ label: "Nombre", required: true, minLength: 2 }),
    },
    can: { create: () => !readOnly || { allowed: false, reason: "Solo lectura." } },
  })
  const notes = defineResource("notes", {
    one: "Nota",
    other: "Notas",
    service: memoryService(note, { rows: [] }),
    title: (row) => row.title,
    fields: {
      id: data(z.number()),
      title: text({ label: "Título" }),
      tagId: relation(() => tags, { label: "Etiqueta", show: "name", load: true, create: CreateMode.form }),
    },
  })
  return { tags, tagService, notes }
}

function Layer({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer client={client} router={memoryRouter("/")} locale={spanish}>
      {children}
    </DataLayer>
  )
}

function Picker({ resource, create }: { resource: ReturnType<typeof setup>["tags"]; create?: boolean }) {
  const [value, setValue] = useState<number | null>(null)
  return (
    <>
      <ResourceCombobox
        resource={resource}
        value={value}
        onValueChange={setValue}
        create={create}
        aria-label="Etiqueta"
      />
      <output aria-label="Elegida">{value === null ? "" : String(value)}</output>
    </>
  )
}

function refOf(component: string) {
  const entry = agent.snapshot().find((item) => item.component === component && !item.offPage)
  if (!entry) throw new Error(`No ${component} on the page.`)
  return entry.ref
}

describe("ResourceCombobox create", () => {
  test("creates what's typed from the text, chooses it, and shows why it couldn't", async () => {
    const user = userEvent.setup({ delay: null })
    const { tags, tagService } = setup()
    render(
      <Layer>
        <Picker resource={tags} create />
      </Layer>,
    )
    const input = screen.getByRole("combobox", { name: "Etiqueta" })
    await user.type(input, "x")
    const invalid = await screen.findByRole("option", { name: /Crear «x»/u })
    await user.click(invalid)
    await waitFor(() => expect(within(invalid).getByText(/create isn't valid/u)).toBeTruthy())
    await user.type(input, "yz")
    await user.click(await screen.findByRole("option", { name: /Crear «xyz»/u }))
    await waitFor(() => expect(tagService.rows().map((row) => row.name)).toContain("xyz"))
    const created = tagService.rows().find((row) => row.name === "xyz")!
    await waitFor(() => expect(screen.getByRole("status", { name: "Elegida" }).textContent).toBe(String(created.id)))
  })

  test("agents create from text or values, and are refused with why", async () => {
    const { tags, tagService } = setup()
    render(
      <Layer>
        <Picker resource={tags} create />
      </Layer>,
    )
    const quick = refOf("resource-quick-create")
    const made = await agent.act({ steps: [{ ref: quick, action: "create", args: [{ text: "Bloqueo" }] }] })
    expect(made.ok).toBe(true)
    expect(tagService.rows().some((row) => row.name === "Bloqueo")).toBe(true)
    await waitFor(() => expect(screen.getByRole("status", { name: "Elegida" }).textContent).not.toBe(""))
    const empty = await agent.act({ steps: [{ ref: quick, action: "create", args: [{ text: " " }] }] })
    expect(parseActionRefusal(empty.error)).toMatchObject({ action: "create", kind: "unavailable" })
    expect(empty.error?.message).toContain("el texto está vacío")
    const invalid = await agent.act({ steps: [{ ref: quick, action: "create", args: [{ values: { name: "a" } }] }] })
    expect(invalid.ok).toBe(false)
    expect(invalid.error?.message).toContain("name")
  })

  test("a session that can't create gets no option, and agents get its reason", async () => {
    const user = userEvent.setup({ delay: null })
    const { tags } = setup(true)
    render(
      <Layer>
        <Picker resource={tags} create />
      </Layer>,
    )
    await user.type(screen.getByRole("combobox", { name: "Etiqueta" }), "Nueva")
    await screen.findByRole("listbox")
    expect(screen.queryByRole("option", { name: /Crear/u })).toBeNull()
    const refused = await agent.act({
      steps: [{ ref: refOf("resource-quick-create"), action: "create", args: [{ text: "Nueva" }] }],
    })
    expect(refused.error?.message).toContain("create no está disponible: Solo lectura.")
  })

  test("inside a ResourceForm, CreateMode.form opens a quick-create form filled with the text", async () => {
    const user = userEvent.setup({ delay: null })
    const { notes, tagService } = setup()
    render(
      <Layer>
        <ResourceForm resource={notes} />
      </Layer>,
    )
    const form = await screen.findByRole("form", { name: "Nuevo nota" })
    await user.type(within(form).getByRole("combobox", { name: /Etiqueta/u }), "Idea")
    await user.click(await screen.findByRole("option", { name: /Crear «Idea»/u }))
    const dialog = await screen.findByRole("dialog", { name: "Nuevo etiqueta" })
    const name = within(dialog).getByRole("textbox", { name: /Nombre/u })
    expect((name as HTMLInputElement).value).toBe("Idea")
    await user.click(within(dialog).getByRole("button", { name: "Crear etiqueta" }))
    await waitFor(() => expect(tagService.rows().some((row) => row.name === "Idea")).toBe(true))
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Nuevo etiqueta" })).toBeNull())
    await waitFor(() =>
      expect((within(form).getByRole("combobox", { name: /Etiqueta/u }) as HTMLInputElement).value).toBe("Idea"),
    )
  })
})
