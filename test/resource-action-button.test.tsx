import { dataLabelsEs } from "@eskais/app-sdk/testing"
import { defineAction, defineBulkAction, defineErrors, httpServiceError, ServiceFailure } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { resourceDetailKey } from "@eskais/app-sdk/blocks/react"
import { QueryClient } from "@tanstack/react-query"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { createAgent } from "@ui-sdk/react/agent"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test } from "vitest"

import { NavDialogs } from "@/components/ui/nav-dialogs"
import { ResourceActionButton } from "@/components/ui/resource-actions"
import { ToastStack } from "@/components/ui/toast"

import { backoffice, CustomerStatus, Permission, type Customer } from "./fixtures/backoffice"
import { settle } from "./overlay-helpers"
import { spanish } from "../packages/app-sdk/test/fixtures/locales"

const agent = createAgent()

afterEach(cleanup)

function Layer({ children, client }: { children: ReactNode; client: QueryClient }) {
  const office = backoffice()
  return (
    <DataLayer
      client={client}
      router={office.router}
      user={{ name: "Ana", permissions: [Permission.customersWrite] }}
      locale={spanish}
      errors={defineErrors({ retry: { attempts: 0 } })}
    >
      {children}
      <NavDialogs />
      <ToastStack labels={{ close: "Cerrar" }} />
    </DataLayer>
  )
}

const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } })

function tooltipOf(button: HTMLElement) {
  const id = button.getAttribute("aria-describedby") ?? button.getAttribute("aria-labelledby")
  return id ? document.getElementById(id) : null
}

function gate() {
  const handlers: { open?: (fail: boolean) => void } = {}
  const done = new Promise<void>((resolve, reject) => {
    handlers.open = (fail) => (fail ? reject(new ServiceFailure(httpServiceError(500, {}))) : resolve())
  })
  return { done, open: (fail: boolean) => handlers.open?.(fail) }
}

// Spec: the notice is one deferred render after the run; a paused thread there outlasts `findByText`'s clock.
const settled = (change: () => void) =>
  act(async () => {
    change()
    await Promise.resolve()
  })

describe("ResourceActionButton on its own", () => {
  test("runs an action with no target, shows it's pending and says when it's done", async () => {
    const pending = gate()
    const download = defineAction({
      id: "reports.download",
      label: "Descargar informe",
      run: () => pending.done,
      success: "Informe listo",
    })
    render(
      <Layer client={newClient()}>
        <ResourceActionButton action={download} />
      </Layer>,
    )
    const button = screen.getByRole("button", { name: "Descargar informe" })
    fireEvent.click(button)
    await waitFor(() => expect(button.getAttribute("aria-busy")).toBe("true"))
    await settled(() => pending.open(false))
    expect(await screen.findByText("Informe listo")).toBeTruthy()
  })

  test("is off with the reason in its tooltip, also when the action confirms, and agents are told why", async () => {
    const office = backoffice()
    const blocked = office.customerService.rows().find((row) => row.status === CustomerStatus.blocked)!
    render(
      <Layer client={newClient()}>
        <ResourceActionButton action={office.blockCustomer} on={blocked} />
      </Layer>,
    )
    await settle()
    const button = screen.getByRole("button", { name: "Bloquear" })
    expect(button.getAttribute("aria-disabled")).toBe("true")
    expect(tooltipOf(button)?.textContent).toBe("Ya está bloqueado.")
    const pressed = await act(() => agent.act({ steps: [{ ref: "Bloquear", action: "press" }] }))
    expect(pressed.ok).toBe(false)
    expect(screen.queryByRole("alertdialog")).toBeNull()
  })

  test("runs a bulk action over the rows it's given", async () => {
    const office = backoffice()
    const done: number[] = []
    const remind = defineBulkAction(office.customers, {
      id: "customers.remind",
      label: "Recordar",
      each: (row) => {
        done.push(row.id)
        return Promise.resolve()
      },
      success: (result) => `${String(result.succeeded.length)} recordatorios`,
    })
    const rows = office.customerService.rows().slice(0, 3)
    render(
      <Layer client={newClient()}>
        <ResourceActionButton action={remind} on={rows} />
      </Layer>,
    )
    await settled(() => fireEvent.click(screen.getByRole("button", { name: "Recordar" })))
    expect(await screen.findByText("3 recordatorios")).toBeTruthy()
    expect(done.toSorted()).toEqual(rows.map((row) => row.id).toSorted())
  })

  test("an optimistic action shows at once, and a failure puts it back and says so", async () => {
    const office = backoffice()
    const client = newClient()
    const row = office.customerService.rows().find((entry) => entry.status === CustomerStatus.active)!
    client.setQueryData(resourceDetailKey(office.customers, String(row.id)), row)
    const failing = gate()
    const block = defineAction(office.customers, {
      id: "customers.quickBlock",
      label: "Bloquear ya",
      run: () => failing.done,
      optimistic: (entry) => ({ ...entry, status: CustomerStatus.blocked }),
    })
    render(
      <Layer client={client}>
        <ResourceActionButton action={block} on={row} />
      </Layer>,
    )
    fireEvent.click(screen.getByRole("button", { name: "Bloquear ya" }))
    const cached = () => client.getQueryData<Customer>(resourceDetailKey(office.customers, String(row.id)))?.status
    await waitFor(() => expect(cached()).toBe(CustomerStatus.blocked))
    await settled(() => failing.open(true))
    expect(await screen.findByText(new RegExp(dataLabelsEs.reverted, "u"))).toBeTruthy()
    expect(cached()).toBe(CustomerStatus.active)
  })
})
