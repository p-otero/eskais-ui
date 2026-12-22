import { QueryClient } from "@tanstack/react-query"
import { act, renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { describe, expect, test } from "vitest"

import {
  defineAction,
  defineApp,
  defineErrors,
  defineResource,
  ErrorReason,
  httpServiceError,
  isEditConflict,
  memoryRouter,
  ServiceFailure,
  type ResourceService,
} from "../../src/index.ts"
import { NewRows } from "../../src/core/constants.ts"
import { TargetKind } from "../../src/index.ts"
import { DataLayer, useAction, useResource, useResourceList, useResourceMutations } from "../../src/react/index.ts"
import { resourceDetailKey } from "../../src/react/entry/blocks.ts"
import { customerFields } from "../customer-fields.ts"
import { backoffice, customer, CustomerStatus, signal, type Customer } from "../fixtures.ts"
import { spanish } from "../fixtures/locales.ts"

function layer() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const user = { id: "ana" }
  const errors = defineErrors({ retry: { attempts: 0 } })
  function wrapper({ children }: { children: ReactNode }) {
    return (
      <DataLayer
        locale={spanish}
        client={client}
        app={defineApp()}
        user={user}
        router={memoryRouter("/customers")}
        errors={errors}
      >
        {children}
      </DataLayer>
    )
  }
  return { client, wrapper }
}

function deferred() {
  const handlers: { settle?: (fail: boolean) => void } = {}
  const done = new Promise<void>((resolve, reject) => {
    handlers.settle = (fail) => (fail ? reject(new ServiceFailure(httpServiceError(500, {}))) : resolve())
  })
  return { done, settle: (fail: boolean) => handlers.settle?.(fail) }
}

describe("edit conflicts in useResourceMutations", () => {
  test("a versioned update from an older version rejects with the server's record, the base and the edit", async () => {
    const { customers, customerService } = backoffice({ versioned: true })
    const { wrapper } = layer()
    const { result, rerender } = renderHook(
      () => ({ record: useResource(customers, 1), mutations: useResourceMutations(customers) }),
      { wrapper },
    )
    await waitFor(() => expect(result.current.record.row).toBeDefined())
    const base = result.current.record.row!
    const read = result.current.record.version
    expect(read).toBeDefined()
    await customerService.update(1, { name: "Cambiado por otro" }, { signal: signal() })
    rerender()
    expect(result.current.record.version).toBe(read)
    const rejected = await result.current.mutations
      .update(1, { name: "Mío" }, { version: result.current.record.version })
      .catch((error: unknown) => error)
    if (!isEditConflict<Customer>(rejected)) throw new Error("Expected an edit conflict.")
    const conflict = rejected
    expect(conflict.error.reason).toBe(ErrorReason.editConflict)
    expect(conflict.current.name).toBe("Cambiado por otro")
    expect(conflict.base?.name).toBe(base.name)
    expect(conflict.mine).toEqual({ name: "Mío" })
    const saved = await result.current.mutations.update(
      1,
      { name: "Mío" },
      { version: customers.versionOf(conflict.current) },
    )
    expect(saved.name).toBe("Mío")
  })

  test("a conflict that isn't about the version (a taken email) stays an ordinary conflict", async () => {
    const { customerService } = backoffice({ versioned: true })
    const taken: ResourceService<Customer, number> = {
      ...customerService,
      update: () => Promise.reject(new ServiceFailure(httpServiceError(409, { detail: "The email is taken." }))),
    }
    const customers = defineResource<Customer>()("taken", {
      one: "Customer",
      other: "Customers",
      schema: customer,
      service: taken,
      title: (row) => row.name,
      fields: customerFields,
    })
    const { wrapper } = layer()
    const { result } = renderHook(() => useResourceMutations(customers), { wrapper })
    const rejected = await result.current.update(1, { email: "a@b.c" }, { version: 1 }).catch((error: unknown) => error)
    expect(isEditConflict(rejected)).toBe(false)
    expect(rejected).toMatchObject({ error: { reason: ErrorReason.conflict } })
  })

  test("an optimistic update shows in the list and the record at once, and goes back when it fails", async () => {
    const { customerService } = backoffice()
    const gate = deferred()
    const slow: ResourceService<Customer, number> = {
      ...customerService,
      update: async (id, patch, context) => {
        await gate.done
        return customerService.update(id, patch, context)
      },
    }
    const customers = defineResource<Customer>()("slow-customers", {
      one: "Customer",
      other: "Customers",
      schema: customer,
      service: slow,
      title: (row) => row.name,
      fields: customerFields,
    })
    const { wrapper, client } = layer()
    const { result } = renderHook(
      () => ({
        list: useResourceList(customers),
        record: useResource(customers, 1),
        mutations: useResourceMutations(customers),
      }),
      { wrapper },
    )
    await waitFor(() => expect(result.current.record.row).toBeDefined())
    await waitFor(() => expect(result.current.list.rows.length).toBeGreaterThan(0))
    const before = result.current.record.row!.name
    let saving: Promise<unknown> = Promise.resolve()
    act(() => {
      saving = result.current.mutations.update(1, { name: "Al momento" }, { optimistic: true }).catch(() => undefined)
    })
    await waitFor(() => expect(result.current.record.row?.name).toBe("Al momento"))
    expect(result.current.list.rows.find((row) => row.id === 1)?.name).toBe("Al momento")
    gate.settle(true)
    await act(() => saving)
    expect(client.getQueryData<Customer>(resourceDetailKey(customers, "1", [null, "ana"]))?.name).toBe(before)
    await waitFor(() => expect(result.current.list.rows.find((row) => row.id === 1)?.name).toBe(before))
  })
})

describe("optimistic actions", () => {
  test("show in every cached copy, refresh after success and don't hold the reload's rows", async () => {
    const { customers, customerService } = backoffice()
    const gate = deferred()
    const block = defineAction(customers, {
      id: "customers.block",
      run: async (row) => {
        await gate.done
        await customerService.update(row.id, { status: CustomerStatus.blocked }, { signal: signal() })
      },
      optimistic: (row) => ({ ...row, status: CustomerStatus.blocked }),
    })
    const { wrapper } = layer()
    const { result } = renderHook(
      () => ({
        list: useResourceList(customers, { refresh: { newRows: NewRows.hold } }),
        record: useResource(customers, 2),
        action: useAction(block),
      }),
      { wrapper },
    )
    await waitFor(() => expect(result.current.record.row).toBeDefined())
    await waitFor(() => expect(result.current.list.rows.length).toBeGreaterThan(0))
    const row = { ...result.current.record.row!, status: CustomerStatus.active }
    await customerService.update(2, { status: CustomerStatus.active }, { signal: signal() })
    await customerService.create(
      { name: "Aaron Nuevo", email: "aaron@example.com", countryId: 34, status: CustomerStatus.active },
      { signal: signal() },
    )
    let running: Promise<unknown> = Promise.resolve()
    act(() => {
      running = result.current.action.run(undefined, { on: row })
    })
    await waitFor(() => expect(result.current.record.row?.status).toBe(CustomerStatus.blocked))
    gate.settle(false)
    await act(() => running)
    await waitFor(() => expect(result.current.list.rows.some((entry) => entry.name === "Aaron Nuevo")).toBe(true))
    expect(result.current.list.newRows).toBe(0)
    expect(result.current.record.row?.status).toBe(CustomerStatus.blocked)
  })

  test("go back in the list and the record when the action fails", async () => {
    const { customers } = backoffice()
    const gate = deferred()
    const block = defineAction(customers, {
      id: "customers.block",
      run: () => gate.done,
      optimistic: (row) => ({ ...row, status: CustomerStatus.blocked }),
    })
    const { wrapper } = layer()
    const { result } = renderHook(
      () => ({ list: useResourceList(customers), record: useResource(customers, 3), action: useAction(block) }),
      { wrapper },
    )
    await waitFor(() => expect(result.current.record.row).toBeDefined())
    const row = result.current.record.row!
    const status = row.status
    let running: Promise<unknown> = Promise.resolve()
    act(() => {
      running = result.current.action.run(undefined, { on: row }).catch(() => undefined)
    })
    await waitFor(() => expect(result.current.record.row?.status).toBe(CustomerStatus.blocked))
    gate.settle(true)
    await act(() => running)
    expect(result.current.record.row?.status).toBe(status)
    expect(result.current.action.error?.reason).toBe(ErrorReason.server)
  })

  test("a remove from an older version rejects with an EditConflict", async () => {
    const { customers, customerService } = backoffice({ versioned: true })
    const { wrapper } = layer()
    const { result } = renderHook(() => useResourceMutations(customers), { wrapper })
    await customerService.update(4, { name: "Otro" }, { signal: signal() })
    const rejected = await result.current
      .remove({ kind: TargetKind.ids, ids: [4] }, { version: 1 })
      .catch((error: unknown) => error)
    if (!isEditConflict<Customer>(rejected)) throw new Error("Expected an edit conflict.")
    expect(rejected.current.name).toBe("Otro")
  })
})
