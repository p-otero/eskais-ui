// Spec: @vitest-environment node

import { QueryClient } from "@tanstack/react-query"
import { expect, test, vi } from "vitest"

import {
  ActionFailure,
  createSession,
  defineAction,
  defineErrors,
  ErrorReason,
  Idempotency,
  PendingError,
  ServiceErrorKind,
  ServiceFailure,
  serviceError,
  UnreadableAnswerError,
} from "../../src/index.ts"
import { createControllerScope } from "../../src/controller/controller.ts"
import { createAction } from "../../src/react/action-controller.ts"
import { createResourceList } from "../../src/react/list-controller.ts"
import { backoffice } from "../fixtures.ts"

test("a 202 and the server's 403 read the action's rows again, as a success does", async () => {
  const { customers, customerService } = backoffice({ count: 3 })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const session = createSession({ user: { id: 1 } })
  const errors = defineErrors({ retry: { attempts: 0 } })
  const scope = createControllerScope()
  const list = createResourceList(customers, { client, session, errors, scope })
  await scope.settled()
  const row = list.getState().rows[0]!
  const reads = vi.spyOn(customerService, "list")
  let status = 202
  const refund = defineAction(customers, {
    id: "customers.refund",
    label: "Refund",
    run: () => {
      throw status === 202
        ? new PendingError("A manager approves it.")
        : new ServiceFailure(serviceError(ServiceErrorKind.forbidden, "Not yours.", { status: 403 }))
    },
  })
  const action = createAction(refund, { client, on: row, session, errors, scope })

  expect(await action.run()).toMatchObject({ ok: false, reason: ActionFailure.pending })
  await vi.waitFor(() => expect(reads).toHaveBeenCalledTimes(1))
  status = 403
  expect(await action.run()).toMatchObject({ ok: false, reason: ActionFailure.denied })
  await vi.waitFor(() => expect(reads).toHaveBeenCalledTimes(2))
  scope.dispose()
})

test("an answer `returns` can't read reads the rows again, once, and is never sent again", async () => {
  const { customers, customerService } = backoffice({ count: 3 })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const session = createSession({ user: { id: 1 } })
  const errors = defineErrors({ reasons: { [ErrorReason.server]: { retry: true } } })
  const scope = createControllerScope()
  const list = createResourceList(customers, { client, session, errors, scope })
  await scope.settled()
  const row = list.getState().rows[0]!
  const reads = vi.spyOn(customerService, "list")
  let calls = 0
  const rename = defineAction(customers, {
    id: "customers.rename",
    label: "Rename",
    idempotency: Idempotency.key,
    optimistic: (customer) => ({ ...customer, name: "Renamed" }),
    run: () => {
      calls += 1
      throw new UnreadableAnswerError("unreadable", ["name"])
    },
  })
  const action = createAction(rename, { client, on: row, session, errors, scope })

  const result = await action.run()
  expect(result).toMatchObject({ ok: false, reason: ActionFailure.unreadable })
  expect(result.ok ? undefined : result.message).toBe("Done, but its answer wasn't understood (name).")
  expect(calls).toBe(1)
  await vi.waitFor(() => expect(reads).toHaveBeenCalled())
  scope.dispose()
})
