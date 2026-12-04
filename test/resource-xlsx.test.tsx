import {
  dataLabelsEs,
  defineImport,
  defineNav,
  FileFormat,
  memoryRouter,
  navItem,
  readXlsx,
  toXlsx,
  type RouterAdapter,
  type Session,
} from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test, vi } from "vitest"

import { NavScreen } from "@/components/ui/nav-screen"
import { ResourcePage } from "@/components/ui/resource-page"

import { customersWorkbook } from "../packages/app-sdk/test/import/xlsx-fixture"
import { backoffice, CustomerStatus } from "./fixtures/backoffice"

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function Layer({ children, session, router }: { children: ReactNode; session?: Session; router?: RouterAdapter }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer
      client={client}
      router={router ?? memoryRouter("/customers")}
      session={session}
      labels={dataLabelsEs}
      locale="es"
    >
      {children}
    </DataLayer>
  )
}

const xlsxType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

describe("Excel in a resource's page", () => {
  test("imports customers from an .xlsx file", async () => {
    const user = userEvent.setup({ delay: null, pointerEventsCheck: 0 })
    const office = backoffice({ count: 0 })
    const importer = defineImport(office.customers, { match: { "E-mail": "email", País: "countryId" } })
    const rows = [
      { name: "Atlas S.L.", email: "hola@atlas.test", country: 34, status: CustomerStatus.active },
      { name: "Bravo", email: "bravo@bravo.test", country: 33, status: CustomerStatus.blocked },
    ]
    const book = await toXlsx(rows, [
      { key: "name", label: "Nombre" },
      { key: "email", label: "E-mail" },
      { key: "country", label: "País", value: (row) => row.country },
      { key: "status", label: "Estado" },
    ])
    render(
      <Layer session={office.session}>
        <ResourcePage resource={office.customers} importer={importer} />
      </Layer>,
    )
    await user.click(await screen.findByRole("button", { name: "Importar archivo" }))
    const dialog = await screen.findByRole("dialog", { name: "Importar clientes" })
    const input = dialog.querySelector<HTMLInputElement>('input[type="file"]')!
    expect(input.accept).toContain(".xlsx")
    await user.upload(input, new File([book], "clientes.xlsx", { type: xlsxType }))
    await user.click(await within(dialog).findByRole("button", { name: "Siguiente" }))
    expect(await within(dialog).findByText("2 filas listas, 0 con errores")).toBeTruthy()
    await user.click(within(dialog).getByRole("button", { name: "Importar 2 filas" }))
    expect(await within(dialog).findByText("2 creadas, 0 actualizadas, 0 con error.")).toBeTruthy()
    expect(office.customerService.rows().map((row) => [row.name, row.countryId])).toEqual([
      ["Atlas S.L.", 34],
      ["Bravo", 33],
    ])
  })

  test("a workbook with more than one sheet lets you choose it, and a damaged file says so", async () => {
    const user = userEvent.setup({ delay: null, pointerEventsCheck: 0 })
    const office = backoffice({ count: 0 })
    render(
      <Layer session={office.session}>
        <ResourcePage resource={office.customers} importer={defineImport(office.customers)} />
      </Layer>,
    )
    await user.click(await screen.findByRole("button", { name: "Importar archivo" }))
    const dialog = await screen.findByRole("dialog", { name: "Importar clientes" })
    const input = dialog.querySelector<HTMLInputElement>('input[type="file"]')!
    await user.upload(input, new File(["PK nope"], "roto.xlsx", { type: xlsxType }))
    expect(await within(dialog).findByText(/No se puede leer este archivo/u)).toBeTruthy()
    await user.upload(input, new File([customersWorkbook()], "clientes.xlsx", { type: xlsxType }))
    const sheet = await within(dialog).findByRole("combobox", { name: "Hoja" })
    expect(sheet.textContent).toContain("Clientes")
    expect(within(dialog).getByText("E-mail")).toBeTruthy()
    await user.click(sheet)
    await user.click(await screen.findByRole("option", { name: "Otros" }))
    expect(await within(dialog).findByText("Código")).toBeTruthy()
    expect(within(dialog).queryByText("E-mail")).toBeNull()
  })

  test("exports the table to .xlsx with its columns' labels, from a menu of formats", async () => {
    const user = userEvent.setup({ delay: null, pointerEventsCheck: 0 })
    const office = backoffice({ count: 3 })
    const files: Blob[] = []
    vi.stubGlobal(
      "URL",
      Object.assign(URL, {
        createObjectURL: (file: Blob) => {
          files.push(file)
          return "blob:export"
        },
        revokeObjectURL: () => {},
      }),
    )
    render(
      <Layer session={office.session}>
        <ResourcePage resource={office.customers} exporter={{ formats: [FileFormat.csv, FileFormat.xlsx] }} />
      </Layer>,
    )
    await user.click(await screen.findByRole("button", { name: "Exportar" }))
    await user.click(await screen.findByRole("menuitem", { name: "Exportar Excel" }))
    await waitFor(() => expect(files).toHaveLength(1))
    expect(files[0]?.type).toBe(xlsxType)
    const table = (await readXlsx(files[0]!)).table()
    expect(table.header).toEqual(["Nombre", "Email", "Estado"])
    expect(table.rows).toHaveLength(3)
    expect(table.rows.map((row) => row[0])).toEqual(
      expect.arrayContaining(office.customerService.rows().map((row) => row.name)),
    )
  })

  test("NavScreen draws a list of your own by the resource's key, and the block's other screens", async () => {
    const office = backoffice({ count: 2 })
    const router = memoryRouter("/customers")
    const row = office.customerService.rows()[0]!
    render(
      <Layer session={office.session} router={router}>
        <NavScreen
          nav={defineNav({ items: [navItem(office.customers)] })}
          lists={{ customers: <h1>Mis clientes</h1> }}
        />
      </Layer>,
    )
    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe("Mis clientes")
    act(() => router.navigate(`/customers/${String(row.id)}`))
    expect(await screen.findByRole("heading", { name: row.name })).toBeTruthy()
  })
})
