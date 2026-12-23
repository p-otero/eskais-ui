import {
  defineResource,
  httpServiceError,
  memoryRouter,
  memoryService,
  ResourceFormMode,
  ServiceFailure,
} from "@eskais/app-sdk"
import { type Recurrence } from "@eskais/app-sdk/features"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { useState, type ReactNode } from "react"
import { renderToString } from "react-dom/server"
import { afterEach, describe, expect, test, vi } from "vitest"
import { z } from "zod"

import { data, date, recurrence } from "@/components/ui/fields"
import { ResourceForm } from "@/components/ui/resource-form"
import { RecurrenceField } from "@/components/ui/resource-recurrence"
import { spanish } from "../packages/app-sdk/test/fixtures/locales"

afterEach(cleanup)

const booking = z.object({
  id: z.number(),
  date: z.string(),
  repeat: z
    .object({
      frequency: z.enum(["daily", "weekly"]),
      interval: z.number().optional(),
      until: z.string().optional(),
      count: z.number().optional(),
    })
    .optional(),
})

function bookingsWith(create: (input: Record<string, unknown>) => Promise<unknown>) {
  const service = memoryService(booking, { rows: [] })
  return defineResource("seriesBookings", {
    one: "Reserva",
    other: "Reservas",
    service: { ...service, create: vi.fn(create) as unknown as typeof service.create },
    title: (row) => row.date,
    fields: {
      id: data(z.number()),
      date: date({ label: "Fecha", required: true }),
      repeat: recurrence({ label: "Repetir", column: false, series: { start: "date" } }),
    },
  })
}

function Layer({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer client={client} router={memoryRouter("/seriesBookings")} locale={spanish}>
      {children}
    </DataLayer>
  )
}

async function choose(name: string, option: string) {
  fireEvent.click(screen.getByRole("combobox", { name }))
  fireEvent.click(await screen.findByRole("option", { name: option }))
}

function Harness() {
  const [value, setValue] = useState<Recurrence | undefined>()
  return (
    <>
      <RecurrenceField value={value} onValueChange={setValue} start="2026-12-01" />
      <output aria-label="Valor">{JSON.stringify(value ?? null)}</output>
    </>
  )
}

const value = () => screen.getByRole("status", { name: "Valor" }).textContent

describe("RecurrenceField", () => {
  test("turns a series on, switches its end, and counts its dates from the first day", async () => {
    render(
      <Layer>
        <Harness />
      </Layer>,
    )
    expect(screen.queryByRole("radiogroup", { name: "Termina" })).toBeNull()
    await choose("Se repite", "Cada semana")
    expect(JSON.parse(value() ?? "")).toEqual({ count: 2, frequency: "weekly" })
    expect(screen.getByText(/^2 fechas, la última el /u)).toBeTruthy()
    fireEvent.click(screen.getByRole("radio", { name: "En una fecha" }))
    expect(JSON.parse(value() ?? "")).toEqual({ frequency: "weekly" })
    expect(screen.queryByText(/fechas, la última/u)).toBeNull()
    await choose("Se repite", "No se repite")
    expect(value()).toBe("null")
  })
})

describe("ResourceForm with a recurrence field", () => {
  test("shows the taken dates of a 409 and saves the free ones only", async () => {
    const create = vi.fn((input: Record<string, unknown>) =>
      input.skipConflicts === true
        ? Promise.resolve({
            items: [
              { id: 1, date: "2026-12-01" },
              { id: 3, date: "2026-12-15" },
            ],
            skipped: ["2026-12-08"],
          })
        : Promise.reject(new ServiceFailure(httpServiceError(409, { message: "Taken", conflicts: ["2026-12-08"] }))),
    )
    const onSaved = vi.fn()
    render(
      <Layer>
        <ResourceForm
          resource={bookingsWith(create)}
          defaults={{ date: "2026-12-01", repeat: { frequency: "weekly", count: 3 } }}
          draft={false}
          onSaved={onSaved}
        />
      </Layer>,
    )
    expect(await screen.findByText(/^3 fechas, la última el /u)).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Crear reserva" }))
    const title = await screen.findByText("Esta fecha ya está ocupada:")
    const alert = title.closest<HTMLElement>('[data-slot="series-conflict-alert"]')
    if (!alert) throw new Error("No alert.")
    expect(alert.getAttribute("role")).toBe("alert")
    expect(within(alert).getByText(/8 dic/u)).toBeTruthy()
    expect(create.mock.lastCall?.[0]).toEqual({ date: "2026-12-01", repeat: { frequency: "weekly", count: 3 } })
    fireEvent.click(within(alert).getByRole("button", { name: "Guardar solo las fechas libres" }))
    await waitFor(() => {
      expect(onSaved).toHaveBeenCalledWith({ id: 1, date: "2026-12-01" })
    })
    expect(create.mock.lastCall?.[0]).toMatchObject({ date: "2026-12-01", skipConflicts: true })
    expect(screen.queryByText("Esta fecha ya está ocupada:")).toBeNull()
  })

  test("a single record's answer saves as before, and the dialog renders on the server", async () => {
    const create = vi.fn(() => Promise.resolve({ id: 9, date: "2026-12-01" }))
    const onSaved = vi.fn()
    render(
      <Layer>
        <ResourceForm
          resource={bookingsWith(create)}
          defaults={{ date: "2026-12-01" }}
          draft={false}
          onSaved={onSaved}
        />
      </Layer>,
    )
    fireEvent.click(await screen.findByRole("button", { name: "Crear reserva" }))
    await waitFor(() => {
      expect(onSaved).toHaveBeenCalledWith({ id: 9, date: "2026-12-01" })
    })
    const html = renderToString(
      <Layer>
        <ResourceForm resource={bookingsWith(create)} mode={ResourceFormMode.dialog} open draft={false} />
      </Layer>,
    )
    expect(html).toContain("Se repite")
  })
})
