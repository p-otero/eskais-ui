import { QueryClient } from "@tanstack/react-query"
import { act, renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { describe, expect, test, vi } from "vitest"

import en from "../../locales/en.json"
import {
  ActionFailure,
  defineAction,
  defineApp,
  defineBulkAction,
  defineErrors,
  defineLocale,
  ErrorReason,
  FeedbackPlace,
  httpServiceError,
  Idempotency,
  ServiceErrorKind,
  ServiceFailure,
  Operation,
  type CallContext,
  type Errors,
} from "../../src/index.ts"
import { ActionStatus } from "../../src/core/constants.ts"
import {
  DataLayer,
  useAction,
  useActionDialog,
  useBulkAction,
  useResourceList,
  useResourceMutations,
} from "../../src/react/index.ts"
import { useReauthenticate } from "../../src/react/entry/auth.ts"
import { backoffice, CustomerStatus } from "../fixtures.ts"

const locale = defineLocale("en", { messages: en })
const offline = new TypeError("Failed to fetch")

function layer(errors: Errors) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const app = defineApp()
  const user = { name: "Ana" }
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <DataLayer client={client} app={app} user={user} locale={locale} errors={errors}>
        {children}
      </DataLayer>
    )
  }
}

describe("error policy in the hooks", () => {
  test("a list re-authenticates once and reads again; a network blip retries without signing out", async () => {
    const { customers, customerService } = backoffice()
    const reauthenticate = vi.fn(() => true)
    const errors = defineErrors({ retry: { delay: () => 0 }, reauthenticate })
    const list = customerService.list.bind(customerService)
    let calls = 0
    vi.spyOn(customerService, "list").mockImplementation((query, context) => {
      calls += 1
      if (calls === 1) return Promise.reject(new ServiceFailure(httpServiceError(401, {})))
      if (calls === 2) return Promise.reject(offline)
      return list(query, context)
    })
    const { result } = renderHook(() => useResourceList(customers), { wrapper: layer(errors) })
    await waitFor(() => expect(result.current.rows).toHaveLength(25))
    expect(reauthenticate).toHaveBeenCalledTimes(1)
    expect(calls).toBe(3)
  })

  test("useReauthenticate registers a dialog's handler while it's mounted", async () => {
    const { customers, customerService } = backoffice()
    const errors = defineErrors({ retry: { delay: () => 0 } })
    const list = customerService.list.bind(customerService)
    let calls = 0
    vi.spyOn(customerService, "list").mockImplementation((query, context) => {
      calls += 1
      return calls === 1 ? Promise.reject(new ServiceFailure(httpServiceError(401, {}))) : list(query, context)
    })
    const handler = vi.fn(() => Promise.resolve(true))
    const { result, unmount } = renderHook(
      () => {
        useReauthenticate(handler)
        return useResourceList(customers)
      },
      { wrapper: layer(errors) },
    )
    await waitFor(() => expect(result.current.rows).toHaveLength(25))
    expect(handler).toHaveBeenCalledTimes(1)
    unmount()
    expect(
      await errors
        .run(() => Promise.reject(new ServiceFailure(httpServiceError(401, {}))), { operation: Operation.query })
        .catch((error: unknown) => error),
    ).toBeInstanceOf(ServiceFailure)
    expect(handler).toHaveBeenCalledTimes(1)
  })

  test("a create retries with one key only when the resource declares it", async () => {
    const { customers, customerService } = backoffice()
    const keyed = { ...customers, options: { ...customers.options, idempotency: { create: Idempotency.key } } }
    const errors = defineErrors({ retry: { delay: () => 0 } })
    const keys: (string | undefined)[] = []
    const created = customerService.rows()[0]!
    const ana = { name: "Ana", email: "ana@example.com", countryId: 34, status: CustomerStatus.active }
    vi.spyOn(customerService, "create").mockImplementation((_input, context) => {
      keys.push(context.idempotencyKey)
      return keys.length === 1 ? Promise.reject(offline) : Promise.resolve(created)
    })
    const wrapper = layer(errors)
    const plain = renderHook(() => useResourceMutations(customers), { wrapper })
    await expect(plain.result.current.create(ana)).rejects.toMatchObject({ kind: ServiceErrorKind.network })
    expect(keys).toEqual([undefined])
    keys.length = 0
    const retried = renderHook(() => useResourceMutations(keyed), { wrapper })
    await act(() => retried.result.current.create(ana))
    expect(keys).toHaveLength(2)
    expect(keys[0]).toBe(keys[1])
  })

  test("useAction tracks its status, guards a double submit and keeps the key when the same input runs again", async () => {
    const keys: (string | undefined)[] = []
    let fail = true
    const charge = defineAction<{ amount: number }, string>({
      id: "orders.charge",
      idempotency: Idempotency.key,
      run: async (_input, context: CallContext) => {
        keys.push(context.idempotencyKey)
        await Promise.resolve()
        if (fail) throw new ServiceFailure(httpServiceError(503, {}))
        return "charged"
      },
    })
    const errors = defineErrors({ retry: { attempts: 0 } })
    const { result } = renderHook(() => useAction(charge), { wrapper: layer(errors) })
    expect(result.current.status).toBe(ActionStatus.idle)
    await act(async () => {
      const first = result.current.run({ amount: 5 })
      const second = result.current.run({ amount: 5 })
      expect(await first).toMatchObject({ ok: false, reason: ActionFailure.unexpected })
      expect(await second).toMatchObject({ ok: false, reason: ActionFailure.unexpected })
    })
    expect(keys).toHaveLength(1)
    expect(result.current.status).toBe(ActionStatus.error)
    expect(result.current.error?.reason).toBe(ErrorReason.server)
    expect(result.current.errorText).toBe(en.errors.server)
    expect(result.current.place).toBe(FeedbackPlace.toast)
    fail = false
    await act(() => result.current.run({ amount: 5 }))
    expect(keys[1]).toBe(keys[0])
    expect(result.current.status).toBe(ActionStatus.success)
    expect(result.current.result).toBe("charged")
    await act(() => result.current.run({ amount: 5 }))
    expect(keys[2]).not.toBe(keys[0])
  })

  test("useActionDialog keeps the error inside, closes on success and refreshes what the action invalidates", async () => {
    const { customers, customerService } = backoffice()
    const errors = defineErrors()
    let fail = true
    const rename = defineAction<{ name: string }, string>({
      id: "customers.renameAll",
      invalidates: () => [customers],
      run: async (input) => {
        if (fail) throw new ServiceFailure(httpServiceError(422, { errors: [{ field: "name", defaultMessage: "x" }] }))
        await customerService.update(1, { name: input.name }, { signal: new AbortController().signal })
        return input.name
      },
    })
    const onSuccess = vi.fn()
    const { result } = renderHook(
      () => ({ dialog: useActionDialog(rename, { onSuccess }), list: useResourceList(customers) }),
      { wrapper: layer(errors) },
    )
    await waitFor(() => expect(result.current.list.rows).toHaveLength(25))
    act(() => result.current.dialog.setOpen(true))
    await act(async () => {
      expect(await result.current.dialog.run({ name: "Aaa" })).toMatchObject({ ok: false })
    })
    expect(result.current.dialog.open).toBe(true)
    expect(result.current.dialog.error?.fields).toEqual([{ path: "name", message: "x" }])
    expect(result.current.dialog.errorText).toBe(en.errors.validation)
    expect(result.current.dialog.place).toBe(FeedbackPlace.toast)
    fail = false
    await act(() => result.current.dialog.run({ name: "Aaa" }))
    expect(result.current.dialog.open).toBe(false)
    expect(result.current.dialog.error).toBeUndefined()
    expect(onSuccess).toHaveBeenCalledWith("Aaa", undefined)
    await waitFor(() => expect(result.current.list.rows[0]?.name).toBe("Aaa"))
    act(() => result.current.dialog.setOpen(true))
    expect(result.current.dialog.status).toBe(ActionStatus.success)
    act(() => result.current.dialog.setOpen(false))
    expect(result.current.dialog.status).toBe(ActionStatus.idle)
  })

  test("useActionDialog with closeOnSuccess false stays open", async () => {
    const save = defineAction({ id: "save", run: () => Promise.resolve("ok") })
    const { result } = renderHook(() => useActionDialog(save, { closeOnSuccess: false }), {
      wrapper: layer(defineErrors()),
    })
    act(() => result.current.setOpen(true))
    await act(() => result.current.run())
    expect(result.current.open).toBe(true)
  })

  test("useBulkAction keeps the failed rows selected and retries only those", async () => {
    const { customers, customerService } = backoffice()
    const rows = customerService.rows().slice(0, 3)
    const declined = new Set([rows[2]!.id])
    const ran: number[] = []
    const refund = defineBulkAction(customers, {
      id: "customers.refund",
      each: (row) => {
        ran.push(row.id)
        if (!declined.has(row.id)) return Promise.resolve()
        return Promise.reject(new ServiceFailure(httpServiceError(402, { code: "card_declined" })))
      },
    })
    const selected: (readonly string[])[] = []
    const selection = { select: (ids: readonly string[]) => selected.push(ids) }
    const { result } = renderHook(() => useBulkAction(refund, { selection }), { wrapper: layer(defineErrors()) })
    await act(() => result.current.run(rows))
    expect(result.current.failed.map((entry) => [entry.row.id, entry.error.code])).toEqual([
      [rows[2]!.id, "card_declined"],
    ])
    expect(selected.at(-1)).toEqual([String(rows[2]!.id)])
    declined.clear()
    ran.length = 0
    await act(() => result.current.retryFailed())
    expect(ran).toEqual([rows[2]!.id])
    expect(result.current.failed).toEqual([])
    expect(selected.at(-1)).toEqual([])
  })
})
