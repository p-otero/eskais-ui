import {
  ActionTargetKind,
  dataLabelsEs,
  defineAction,
  defineBulkAction,
  defineErrors,
  ErrorReason,
  Feedback,
  httpServiceError,
  SelectionMode,
  ServiceFailure,
  type Errors,
  type RouterAdapter,
} from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test } from "vitest"

import { ResourceActionButton } from "@/components/ui/resource-actions"
import { ResourceTable } from "@/components/ui/resource-table"
import { ToastStack } from "@/components/ui/toast"

import { backoffice, type Customer } from "./fixtures/backoffice"
import { spanish } from "../packages/app-sdk/test/fixtures/locales"

afterEach(cleanup)

function Layer({ children, router, errors }: { children: ReactNode; router: RouterAdapter; errors: Errors }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer client={client} router={router} locale={spanish} errors={errors}>
      {children}
      <ToastStack labels={{ close: "Cerrar" }} />
    </DataLayer>
  )
}

const declined = () => new ServiceFailure(httpServiceError(402, { code: "card_declined", detail: "ERR_CARD_402" }))

describe("action feedback in the blocks", () => {
  test("a bulk action keeps the failed rows selected, says why, and retries only them", async () => {
    const office = backoffice()
    const ran: number[] = []
    let failing = true
    const refund = defineBulkAction<Customer>({
      id: "customers.refund",
      label: "Reembolsar",
      resource: office.customers,
      parallel: 1,
      each: (row) => {
        ran.push(row.id)
        return failing && ran.length === 2 ? Promise.reject(declined()) : Promise.resolve()
      },
    })
    const errors = defineErrors({ codes: { card_declined: { message: "Tarjeta rechazada." } } })
    render(
      <Layer router={office.router} errors={errors}>
        <ResourceTable resource={office.customers} actions={[refund]} selection={SelectionMode.multiple} />
      </Layer>,
    )
    const table = await screen.findByRole("table", { name: "Clientes" })
    await waitFor(() => expect(within(table).getAllByRole("checkbox").length).toBeGreaterThan(3))
    const boxes = () => within(table).getAllByRole("checkbox").slice(1, 4)
    for (const box of boxes()) fireEvent.click(box)
    fireEvent.click(await screen.findByRole("button", { name: "Reembolsar" }))
    expect(await screen.findByText("2 correctos, 1 con error")).toBeTruthy()
    expect(screen.getByText(/Tarjeta rechazada\./u)).toBeTruthy()
    expect(screen.queryByText(/ERR_CARD_402/u)).toBeNull()
    await waitFor(() =>
      expect(boxes().map((box) => box.getAttribute("aria-checked"))).toEqual(["false", "true", "false"]),
    )
    const failedId = ran[1]!
    failing = false
    ran.length = 0
    fireEvent.click(screen.getByRole("button", { name: "Reintentar los fallidos (1)" }))
    await waitFor(() => expect(ran).toEqual([failedId]))
    await waitFor(() => expect(boxes().every((box) => box.getAttribute("aria-checked") === "false")).toBe(true))
  })

  test("a failed action's toast reads the reason from the catalog, never the raw message", async () => {
    const office = backoffice()
    const archive = defineAction<unknown, void, string>({
      id: "archive",
      label: "Archivar",
      run: () => Promise.reject(new ServiceFailure(httpServiceError(503, { detail: "upstream_timeout_xyz" }))),
    })
    render(
      <Layer router={office.router} errors={defineErrors({ retry: { attempts: 0 } })}>
        <ResourceActionButton action={archive} target={{ kind: ActionTargetKind.none }} />
      </Layer>,
    )
    fireEvent.click(screen.getByRole("button", { name: "Archivar" }))
    expect(await screen.findByText(dataLabelsEs.errors[ErrorReason.server])).toBeTruthy()
    expect(screen.queryByText(/upstream_timeout_xyz/u)).toBeNull()
  })

  test("an error whose feedback is a dialog offers to try again", async () => {
    const office = backoffice()
    let tries = 0
    const publish = defineAction({
      id: "publish",
      label: "Publicar",
      feedback: { error: Feedback.dialog },
      run: () => (++tries === 1 ? Promise.reject(new ServiceFailure(httpServiceError(409, {}))) : Promise.resolve()),
    })
    render(
      <Layer router={office.router} errors={defineErrors()}>
        <ResourceActionButton action={publish} target={{ kind: ActionTargetKind.none }} />
      </Layer>,
    )
    fireEvent.click(screen.getByRole("button", { name: "Publicar" }))
    const dialog = await screen.findByRole("alertdialog")
    expect(within(dialog).getByText(dataLabelsEs.errors[ErrorReason.conflict])).toBeTruthy()
    fireEvent.click(within(dialog).getByRole("button", { name: dataLabelsEs.retry }))
    await waitFor(() => expect(tries).toBe(2))
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull())
  })
})
