import { QueryClient } from "@tanstack/react-query"
import { cleanup, render } from "@testing-library/react"
import { z } from "zod"
import { afterEach, describe, expect, test } from "vitest"

import {
  ActionFailure,
  data,
  decisionOf,
  defineAction,
  defineApp,
  defineResource,
  memoryService,
  RefusalKind,
  textField,
} from "../../src/index.ts"
import { ActionRefusedError } from "../../src/index.ts"
import { DataLayer, useDataLayer } from "../../src/react/index.ts"
import { runAction } from "../../src/react/entry/blocks.ts"
import { runActionNow, throwIfFailed, type Notice } from "../../src/react/index.ts"

afterEach(cleanup)

const order = z.object({ id: z.number(), status: z.string() })

describe("a block's run keeps the app's refusal", () => {
  test("runActionNow reports the can that denied it, not an unavailable step", async () => {
    const service = memoryService(order, { rows: [{ id: 1, status: "locked" }] })
    const orders = defineResource("orders", {
      one: "Order",
      other: "Orders",
      service,
      title: (row) => row.status,
      fields: {
        id: data(z.number()),
        status: textField(),
      },
    })
    const archive = defineAction(orders, {
      id: "orders.archive",
      can: ({ row }) => row?.status !== "locked",
      run: () => Promise.resolve(),
    })
    const app = defineApp({ resources: [orders], actions: [archive] })
    const client = new QueryClient()
    let layer: ReturnType<typeof useDataLayer> | undefined
    function Grab() {
      layer = useDataLayer()
      return null
    }
    render(
      <DataLayer app={app} client={client}>
        <Grab />
      </DataLayer>,
    )
    const notices: Notice[] = []
    const row = { id: 1, status: "locked" }
    const result = await runActionNow(archive, {
      on: row,
      client,
      layer: layer!,
      notify: (notice) => {
        notices.push(notice)
      },
    })
    expect(result).toMatchObject({ ok: false, reason: ActionFailure.denied, decision: { code: RefusalKind.refused } })
    const read = result.ok ? undefined : decisionOf(result.error)
    expect(read !== undefined && "rule" in read && read.rule !== undefined).toBe(true)
    expect(() => throwIfFailed(result)).toThrow(ActionRefusedError)
  })

  test("runAction resolves the same result as useAction's, never rejecting", async () => {
    const service = memoryService(order, { rows: [{ id: 1, status: "locked" }] })
    const orders = defineResource("orders", {
      one: "Order",
      other: "Orders",
      service,
      title: (row) => row.status,
      fields: {
        id: data(z.number()),
        status: textField(),
      },
    })
    const archive = defineAction(orders, {
      id: "orders.archive",
      run: (): Promise<void> => Promise.reject(new Error("disk full")),
    })
    const app = defineApp({ resources: [orders], actions: [archive] })
    const client = new QueryClient()
    let layer: ReturnType<typeof useDataLayer> | undefined
    function Grab() {
      layer = useDataLayer()
      return null
    }
    render(
      <DataLayer app={app} client={client}>
        <Grab />
      </DataLayer>,
    )
    const result = await runAction(client, archive, { on: { id: 1, status: "locked" } }, layer!)
    expect(result).toMatchObject({ ok: false, reason: ActionFailure.unexpected })
    expect(() => throwIfFailed(result)).toThrow("disk full")
  })
})
