import {
  ActionScope,
  ActionTargetKind,
  dataLabelsEs,
  defineAction,
  defineBulkAction,
  defineErrors,
  httpServiceError,
  ServiceFailure,
  type ActionTarget,
} from "@eskais/app-sdk"
import { DataLayer, resourceDetailKey } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { createAgent } from "@ui-sdk/react/agent"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test } from "vitest"

import { ResourceActionButton } from "@/components/ui/resource-actions"
import { ToastStack } from "@/components/ui/toast"

import { backoffice, CustomerStatus, type Customer } from "./fixtures/backoffice"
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
      locale={spanish}
      errors={defineErrors({ retry: { attempts: 0 } })}
    >
      {children}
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
    pending.open(false)
    expect(await screen.findByText("Informe listo")).toBeTruthy()
  })

  test("is off with the reason in its tooltip, also when the action confirms, and agents are told why", async () => {
    const office = backoffice()
    const blocked = office.customerService.rows().find((row) => row.status === CustomerStatus.blocked)!
    render(
      <Layer client={newClient()}>
        <ResourceActionButton action={office.blockCustomer} target={{ kind: ActionTargetKind.row, row: blocked }} />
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
    const remind = defineBulkAction<Customer>({
      id: "customers.remind",
      label: "Recordar",
      resource: office.customers,
      scope: [ActionScope.bulk],
      each: (row) => {
        done.push(row.id)
        return Promise.resolve()
      },
      success: (result) => `${String(result.succeeded.length)} recordatorios`,
    })
    const rows = office.customerService.rows().slice(0, 3)
    const target: ActionTarget<unknown> = { kind: ActionTargetKind.rows, rows }
    render(
      <Layer client={newClient()}>
        <ResourceActionButton action={remind} target={target} />
      </Layer>,
    )
    fireEvent.click(screen.getByRole("button", { name: "Recordar" }))
    expect(await screen.findByText("3 recordatorios")).toBeTruthy()
    expect(done.toSorted()).toEqual(rows.map((row) => row.id).toSorted())
  })

  test("an optimistic action shows at once, and a failure puts it back and says so", async () => {
    const office = backoffice()
    const client = newClient()
    const row = office.customerService.rows().find((entry) => entry.status === CustomerStatus.active)!
    client.setQueryData(resourceDetailKey(office.customers, String(row.id)), row)
    const failing = gate()
    const block = defineAction<Customer>({
      id: "customers.quickBlock",
      label: "Bloquear ya",
      resource: office.customers,
      run: () => failing.done,
      optimistic: (entry) => ({ ...entry, status: CustomerStatus.blocked }),
    })
    render(
      <Layer client={client}>
        <ResourceActionButton action={block} target={{ kind: ActionTargetKind.row, row }} />
      </Layer>,
    )
    fireEvent.click(screen.getByRole("button", { name: "Bloquear ya" }))
    const cached = () => client.getQueryData<Customer>(resourceDetailKey(office.customers, String(row.id)))?.status
    await waitFor(() => expect(cached()).toBe(CustomerStatus.blocked))
    failing.open(true)
    expect(await screen.findByText(new RegExp(dataLabelsEs.reverted, "u"))).toBeTruthy()
    expect(cached()).toBe(CustomerStatus.active)
  })
})
