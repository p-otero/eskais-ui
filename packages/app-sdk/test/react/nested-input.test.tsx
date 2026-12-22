import { act, renderHook } from "@testing-library/react"
import { QueryClient } from "@tanstack/react-query"
import type { ReactNode } from "react"
import { describe, expect, expectTypeOf, test } from "vitest"
import { z } from "zod"

import en from "../../locales/en.json"
import {
  data,
  groupField,
  defineLocale,
  defineResource,
  linesField,
  memoryService,
  numberField,
  restService,
  textField,
  type CreateInput,
  type ResourceService,
} from "../../src/index.ts"
import { springService } from "../../src/entry/spring.ts"
import { DataLayer, useResourceMutations } from "../../src/react/index.ts"

const line = z.object({
  id: z.number(),
  productId: z.number(),
  product: z.object({ name: z.string() }),
  quantity: z.number(),
  unitCost: z.number(),
})
const purchaseOrder = z.object({ id: z.number(), supplier: z.string(), lines: z.array(line), total: z.number() })
type PurchaseOrder = z.infer<typeof purchaseOrder>
type PurchaseOrderInput = { supplier: string; lines: { productId: number; quantity: number; unitCost: number }[] }

function ordersService(): ResourceService<
  PurchaseOrder,
  number,
  Record<string, unknown>,
  PurchaseOrderInput,
  PurchaseOrderInput
> & {
  bodies: unknown[]
} {
  const memory = memoryService(purchaseOrder, { rows: [] })
  const bodies: unknown[] = []
  return {
    ...memory,
    bodies,
    create(input, context) {
      bodies.push(input)
      const lines = input.lines.map((entry, index) => ({
        ...entry,
        id: index + 1,
        product: { name: `#${String(entry.productId)}` },
      }))
      const total = lines.reduce((sum, entry) => sum + entry.quantity * entry.unitCost, 0)
      return memory.create({ supplier: input.supplier, lines, total }, context)
    },
    update(id, patch, context) {
      bodies.push(patch)
      return memory.update(id, { supplier: patch.supplier }, context)
    },
  }
}

const locale = defineLocale("en", { messages: en })

describe("a resource's create and update bodies", () => {
  test("come from its fields, so create and update take an order with its lines", async () => {
    const service = ordersService()
    const orders = defineResource("purchase-orders-nested", {
      one: "Purchase order",
      other: "Purchase orders",
      service,
      title: (row) => row.supplier,
      fields: {
        id: data(z.number()),
        supplier: textField({ required: true }),
        lines: linesField(
          {
            id: data(z.number()),
            productId: numberField({ required: true }),
            product: groupField({ name: textField() }, { readOnly: true }),
            quantity: numberField({ required: true }),
            unitCost: numberField({ required: true }),
          },
          { required: true },
        ),
        total: numberField({ readOnly: true }),
      },
    })
    const client = new QueryClient()
    const wrapper = ({ children }: { children: ReactNode }) => (
      <DataLayer locale={locale} client={client}>
        {children}
      </DataLayer>
    )
    const { result } = renderHook(() => useResourceMutations(orders), { wrapper })
    expectTypeOf(result.current.create).parameter(0).branded.toEqualTypeOf<PurchaseOrderInput>()
    expectTypeOf(result.current.update).parameter(1).branded.toEqualTypeOf<Partial<PurchaseOrderInput>>()
    let created: PurchaseOrder | undefined
    await act(async () => {
      created = await result.current.create({
        supplier: "Greenhill",
        lines: [{ productId: 4, quantity: 3, unitCost: 0.5 }],
      })
    })
    expect(service.bodies[0]).toEqual({ supplier: "Greenhill", lines: [{ productId: 4, quantity: 3, unitCost: 0.5 }] })
    expect(created).toMatchObject({ supplier: "Greenhill", total: 1.5, lines: [{ id: 1, productId: 4 }] })
  })

  test("stay partial rows for a resource whose service doesn't say", () => {
    const customer = z.object({ id: z.number(), name: z.string() })
    const customers = defineResource("customers-partial", {
      one: "Customer",
      other: "Customers",
      service: memoryService(customer, { rows: [] }),
      title: (row) => row.name,
      fields: {
        id: data(z.number()),
        name: textField(),
      },
    })
    const { result } = renderHook(() => useResourceMutations(customers), {
      wrapper: ({ children }) => <DataLayer locale={locale}>{children}</DataLayer>,
    })
    expectTypeOf(result.current.create).parameter(0).toEqualTypeOf<CreateInput<typeof customers>>()
    expect(result.current.create).toBeTypeOf("function")
  })

  test("restService and springService take the bodies as type parameters", () => {
    const rest = restService<PurchaseOrder, number, Record<string, unknown>, PurchaseOrderInput>("/api/purchase-orders")
    const spring = springService<PurchaseOrder, number, Record<string, unknown>, PurchaseOrderInput>(
      "/api/purchaseOrders",
    )
    expectTypeOf(rest.create).parameter(0).toEqualTypeOf<PurchaseOrderInput>()
    expectTypeOf(spring.update).parameter(1).toEqualTypeOf<Partial<PurchaseOrder>>()
    expect([typeof rest.create, typeof spring.update]).toEqual(["function", "function"])
  })
})
