import { dataLabelsEs } from "@eskais/app-sdk/testing"
import {
  defineAction,
  defineBulkAction,
  defineErrors,
  ErrorMessage,
  ErrorReason,
  FeedbackPlace,
  httpServiceError,
  ServiceFailure,
  type Errors,
  type RouterAdapter,
} from "@eskais/app-sdk"
import { SelectionMode } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test } from "vitest"

import { NavDialogs } from "@/components/ui/nav-dialogs"
import { ResourceActionButton } from "@/components/ui/resource-actions"
import { ResourceTable } from "@/components/ui/resource-table"
import { ToastStack } from "@/components/ui/toast"

import { backoffice } from "./fixtures/backoffice"
import { spanish } from "../packages/app-sdk/test/fixtures/locales"

afterEach(cleanup)

function Layer({ children, router, errors }: { children: ReactNode; router: RouterAdapter; errors: Errors }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer client={client} router={router} locale={spanish} errors={errors}>
      {children}
      <ToastStack labels={{ close: "Cerrar" }} />
      <NavDialogs />
    </DataLayer>
  )
}

const declined = () => new ServiceFailure(httpServiceError(402, { code: "card_declined", detail: "ERR_CARD_402" }))

describe("action feedback in the blocks", () => {
  test("a bulk action keeps the failed rows selected, says why, and retries only them", async () => {
    const office = backoffice()
    const ran: number[] = []
    let failing = true
    const refund = defineBulkAction(office.customers, {
      id: "customers.refund",
      label: "Reembolsar",
      parallel: 1,
      each: (row) => {
        ran.push(row.id)
        return failing && ran.length === 2 ? Promise.reject(declined()) : Promise.resolve()
      },
    })
    const errors = defineErrors({ codes: { card_declined: { message: "Tarjeta rechazada." } } })
    render(
      <Layer router={office.router} errors={errors}>
        <ResourceTable
          resource={office.customers}
          rowActions={[refund]}
          bulkActions={[refund]}
          selection={SelectionMode.multiple}
        />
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

  test("with messageSource catalog, a failed action's toast reads the reason from the catalog, never the server's", async () => {
    const office = backoffice()
    const archive = defineAction<unknown, void, string>({
      id: "archive",
      label: "Archivar",
      run: () => Promise.reject(new ServiceFailure(httpServiceError(503, { detail: "upstream_timeout_xyz" }))),
    })
    render(
      <Layer
        router={office.router}
        errors={defineErrors({ retry: { attempts: 0 }, messageSource: ErrorMessage.catalog })}
      >
        <ResourceActionButton action={archive} />
      </Layer>,
    )
    fireEvent.click(screen.getByRole("button", { name: "Archivar" }))
    expect(await screen.findByText(dataLabelsEs.errors[ErrorReason.server])).toBeTruthy()
    expect(screen.queryByText(/upstream_timeout_xyz/u)).toBeNull()
  })

  test("an error whose place is a dialog offers to try again", async () => {
    const office = backoffice()
    let tries = 0
    const publish = defineAction({
      id: "publish",
      label: "Publicar",
      run: () => (++tries === 1 ? Promise.reject(new ServiceFailure(httpServiceError(409, {}))) : Promise.resolve()),
    })
    render(
      <Layer
        router={office.router}
        errors={defineErrors({ reasons: { [ErrorReason.conflict]: { place: FeedbackPlace.dialog } } })}
      >
        <ResourceActionButton action={publish} />
      </Layer>,
    )
    fireEvent.click(screen.getByRole("button", { name: "Publicar" }))
    const dialog = await screen.findByRole("alertdialog")
    expect(within(dialog).getByText(dataLabelsEs.errors[ErrorReason.conflict])).toBeTruthy()
    fireEvent.click(within(dialog).getByRole("button", { name: dataLabelsEs.retry }))
    await waitFor(() => expect(tries).toBe(2))
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull())
  })

  test("a screen's overrides: no confirmation, its own success sentence and its own confirmation words", async () => {
    const office = backoffice()
    let runs = 0
    const archive = defineAction({
      id: "archive",
      label: "Archivar",
      confirm: { tone: "destructive", title: "¿Archivar?" },
      run: () => {
        runs++
        return Promise.resolve()
      },
    })
    const errors = defineErrors({ retry: { attempts: 0 } })
    const { unmount } = render(
      <Layer router={office.router} errors={errors}>
        <ResourceActionButton
          action={archive}
          confirm={{ archive: false }}
          success={{ archive: "Archivado a mano." }}
        />
      </Layer>,
    )
    const button = screen.getByRole("button", { name: "Archivar" })
    expect(button.getAttribute("data-agent-confirm")).toBe("¿Archivar?")
    fireEvent.click(button)
    expect(await screen.findByText("Archivado a mano.")).toBeTruthy()
    expect(runs).toBe(1)
    expect(screen.queryByRole("alertdialog")).toBeNull()
    unmount()
    render(
      <Layer router={office.router} errors={errors}>
        <ResourceActionButton action={archive} confirm={{ archive: { title: "¿Lo archivamos?" } }} />
      </Layer>,
    )
    fireEvent.click(screen.getByRole("button", { name: "Archivar" }))
    expect(within(await screen.findByRole("alertdialog")).getByText("¿Lo archivamos?")).toBeTruthy()
  })
})
