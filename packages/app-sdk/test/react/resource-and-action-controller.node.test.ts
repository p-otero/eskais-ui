// Spec: @vitest-environment node

import { QueryClient } from "@tanstack/react-query"
import { describe, expect, test } from "vitest"

import {
  ActionStatus,
  ActionTargetKind,
  AppActionRefusedError,
  Concurrency,
  createControllerScope,
  createSession,
  defineAction,
  defineErrors,
  Idempotency,
  ServiceErrorKind,
  ServiceFailure,
  serviceError,
} from "../../src/index.ts"
import { createAction, createResource, createResourceList } from "../../src/react/index.ts"
import { backoffice, CustomerStatus, type Customer } from "../fixtures.ts"

describe("createResource and createAction (pure Node, no DOM)", () => {
  test("createResource loads, switches ids, resolves relations, handles 404 and disposes cleanly", async () => {
    expect(typeof document).toBe("undefined")
    const { customers } = backoffice({ count: 5 })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const session = createSession({ user: { id: 1, name: "Ana" } })
    const scope = createControllerScope()

    const detail = createResource(customers, 1, {
      client,
      session,
      paths: ["country.name"],
      scope,
    })
    await detail.settled()
    const first = detail.getState()
    expect(first.isLoading).toBe(false)
    expect(first.row?.id).toBe(1)
    expect(detail.getState()).toBe(first)

    detail.setId(2)
    await detail.settled()
    expect(detail.getState().row?.id).toBe(2)

    detail.setId(999)
    await detail.settled()
    expect(detail.getState().error?.kind).toBe(ServiceErrorKind.notFound)

    detail.setId(undefined)
    expect(detail.getState().isLoading).toBe(false)

    scope.reset()
    await scope.settled()
    expect(detail.getState().row?.id).toBe(1)

    scope.dispose()
    expect(scope.size()).toBe(0)
    expect(
      client
        .getQueryCache()
        .getAll()
        .every((entry) => entry.getObserversCount() === 0),
    ).toBe(true)
  })

  test("createAction runs optimistically, rolls back on failure, reuses idempotency key, enforces concurrency and checks permissions", async () => {
    const { customers, customerService } = backoffice({ count: 4 })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const session = createSession({ user: { id: 1, name: "Ana" } })
    const errors = defineErrors({ retry: { attempts: 0 } })
    const scope = createControllerScope()

    const list = createResourceList(customers, { client, session, errors, scope })
    const detail = createResource(customers, 1, { client, session, errors, scope })
    await scope.settled()
    const row1 = detail.getState().row!
    expect(row1.status).toBe(CustomerStatus.active)

    let shouldFail = true
    const seenKeys: (string | undefined)[] = []
    let releaseSecond: (() => void) | undefined

    const block = defineAction<Customer>({
      id: "customers.block",
      label: "Block",
      resource: customers,
      concurrency: Concurrency.block,
      idempotency: Idempotency.key,
      can: (row) => (row?.status === CustomerStatus.blocked ? { allowed: false, reason: "Already blocked" } : true),
      optimistic: (row) => ({ ...row, status: CustomerStatus.blocked }),
      run: async (target, _input, context) => {
        seenKeys.push(context.idempotencyKey)
        if (shouldFail) {
          throw new ServiceFailure(serviceError(ServiceErrorKind.server, "Offline"))
        }
        if (releaseSecond !== undefined) {
          await new Promise<void>((resolve) => {
            const done = releaseSecond
            releaseSecond = undefined
            done?.()
            resolve()
          })
        }
        const id = target.kind === ActionTargetKind.row ? target.row.id : 1
        return customerService.update(id, { status: CustomerStatus.blocked }, { signal: context.signal })
      },
    })

    const action = createAction(block, {
      client,
      target: { kind: ActionTargetKind.row, row: row1 },
      session,
      errors,
      scope,
    })

    expect(action.getState().allowed).toBe(true)

    await expect(action.run()).rejects.toBeInstanceOf(ServiceFailure)
    expect(action.getState().status).toBe(ActionStatus.error)
    expect(detail.getState().row?.status).toBe(CustomerStatus.active)
    expect(list.getState().rows.find((row) => row.id === 1)?.status).toBe(CustomerStatus.active)

    shouldFail = false
    let gateResolve: (() => void) | undefined
    const slowBlock = defineAction<Customer>({
      id: "customers.slow-block",
      label: "Slow block",
      resource: customers,
      concurrency: Concurrency.block,
      run: async () => {
        await new Promise<void>((resolve) => {
          gateResolve = resolve
        })
      },
    })
    const slow = createAction(slowBlock, {
      client,
      target: { kind: ActionTargetKind.row, row: row1 },
      session,
      errors,
      scope,
    })
    const p1 = slow.run({ note: "a" })
    const p2 = slow.run({ note: "a" })
    expect(p2).toBe(p1)
    await expect(slow.run({ note: "b" })).rejects.toBeInstanceOf(AppActionRefusedError)
    gateResolve?.()
    await slow.settled()

    await action.run()
    await scope.settled()
    expect(seenKeys).toHaveLength(2)
    expect(seenKeys[0]).toBeDefined()
    expect(seenKeys[1]).toBe(seenKeys[0])
    expect(action.getState().status).toBe(ActionStatus.success)
    expect(detail.getState().row?.status).toBe(CustomerStatus.blocked)
    expect(list.getState().rows.find((row) => row.id === 1)?.status).toBe(CustomerStatus.blocked)

    const blockedRow = detail.getState().row!
    const blockedAction = createAction(block, {
      client,
      target: { kind: ActionTargetKind.row, row: blockedRow },
      session,
      errors,
      scope,
    })
    expect(blockedAction.getState().allowed).toEqual({ allowed: false, reason: "Already blocked" })
    await expect(blockedAction.run()).rejects.toBeInstanceOf(AppActionRefusedError)
    expect(blockedAction.getState().status).toBe(ActionStatus.error)

    scope.reset()
    expect(action.getState().status).toBe(ActionStatus.idle)
    scope.dispose()
    expect(scope.size()).toBe(0)
  })
})
