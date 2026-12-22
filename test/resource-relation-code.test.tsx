import {
  defineResource,
  FieldKind,
  FormStage,
  memoryRouter,
  memoryService,
  type ResourceService,
} from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test } from "vitest"
import { z } from "zod"

import { data, text, relation } from "@/components/ui/fields"
import { ResourceForm } from "@/components/ui/resource-form"
import { ResourceTable } from "@/components/ui/resource-table"
import { spanish } from "../packages/app-sdk/test/fixtures/locales"

afterEach(cleanup)

const role = z.object({ code: z.string(), name: z.string() })
const user = z.object({ id: z.number(), name: z.string(), roleCode: z.string() })

function store() {
  const requested: unknown[][] = []
  const roleService = memoryService(role, {
    idField: "code",
    rows: [
      { code: "ADMIN", name: "Administración" },
      { code: "EDITOR", name: "Edición" },
      { code: "007", name: "Agente" },
    ],
  })
  const counted: ResourceService<z.infer<typeof role>, string> = {
    ...roleService,
    getMany: (ids, context) => {
      requested.push([...ids])
      return roleService.getMany!(ids, context)
    },
  }
  const roles = defineResource("code-roles", {
    one: "Rol",
    other: "Roles",
    id: "code",
    service: counted,
    title: (row) => row.name,
    fields: {
      code: text({ label: "Código", required: true }),
      name: text({ label: "Nombre", required: true }),
    },
  })
  const userService = memoryService(user, {
    rows: [
      { id: 1, name: "Ana", roleCode: "007" },
      { id: 2, name: "Luis", roleCode: "ADMIN" },
      { id: 3, name: "Marta", roleCode: "007" },
    ],
  })
  const users = defineResource("code-users", {
    one: "Usuario",
    other: "Usuarios",
    service: userService,
    title: (row) => row.name,
    fields: {
      id: data(z.number()),
      name: text({ label: "Nombre" }),
      roleCode: relation(() => roles, { label: "Rol", required: true, show: "name", load: true }),
    },
  })
  return { roles, users, userService, requested }
}

function Layer({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer client={client} router={memoryRouter("/")} locale={spanish}>
      {children}
    </DataLayer>
  )
}

describe("a relation keyed by a code", () => {
  test("a code that looks like a number stays text", () => {
    const { roles } = store()
    expect(roles.parseId("007")).toBe("007")
    expect(roles.idKey(roles.parseId("ADMIN"))).toBe("ADMIN")
    const keyedByCode = defineResource("code-numbered-roles", {
      one: "Rol",
      other: "Roles",
      id: "code",
      service: memoryService({ rows: [] }),
      title: (row) => row.name,
      fields: { id: data(z.number()), code: text({ required: true }), name: text({ required: true }) },
    })
    expect(keyedByCode.parseId("007")).toBe("007")
  })

  test("the column shows the related title, read with one getMany of the page's codes", async () => {
    const { users, requested } = store()
    render(
      <Layer>
        <ResourceTable resource={users} />
      </Layer>,
    )
    const table = await screen.findByRole("table", { name: "Usuarios" })
    await waitFor(() => expect(within(table).getAllByText("Agente")).toHaveLength(2))
    expect(within(table).getByText("Administración")).toBeTruthy()
    expect(within(table).queryByText("007")).toBeNull()
    expect(requested).toEqual([["007", "ADMIN"]])
  })

  test("the form picks the code with a combobox and saves it", async () => {
    const press = userEvent.setup({ delay: null })
    const { users, userService } = store()
    expect(users.formFields(FormStage.edit).find((field) => field.key === "roleCode")?.kind).toBe(FieldKind.resource)
    render(
      <Layer>
        <ResourceForm resource={users} id={1} />
      </Layer>,
    )
    const form = await screen.findByRole("form", { name: "Editar Ana" })
    await waitFor(() => expect(within(form).getByRole("combobox", { name: /Rol/u })).toHaveProperty("value", "Agente"))
    const combobox = within(form).getByRole("combobox", { name: /Rol/u })
    await press.clear(combobox)
    await press.type(combobox, "Edi")
    await press.click(await screen.findByRole("option", { name: "Edición" }))
    await press.click(within(form).getByRole("button", { name: "Guardar cambios" }))
    await waitFor(() => expect(userService.rows().find((row) => row.id === 1)?.roleCode).toBe("EDITOR"))
  })
})
