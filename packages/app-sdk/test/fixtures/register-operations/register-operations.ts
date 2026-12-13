// Workaround: compiled alone by test/permissions/permissions.test.ts, since the augmentation types every `requires`.
import { expectTypeOf } from "vitest"

import {
  defineAction,
  definePermissions,
  type ActionOptions,
  type ColumnDef,
  type FieldDef,
  type RegisteredOperation,
} from "../../../src/index.ts"

const Op = { read: "read", write: "write", approve: "approve" } as const

const permissions = definePermissions({ operations: Op, uses: { list: Op.read, update: Op.write } })

declare module "../../../src/index.ts" {
  interface Register {
    permissions: typeof permissions
  }
}

expectTypeOf<RegisteredOperation>().toEqualTypeOf<"read" | "write" | "approve">()
expectTypeOf<NonNullable<ActionOptions<unknown, void, void>["requires"]>>().toEqualTypeOf<
  "read" | "write" | "approve" | false
>()
expectTypeOf<NonNullable<ColumnDef<{ total: number }>["requires"]>>().toEqualTypeOf<"read" | "write" | "approve">()
expectTypeOf<NonNullable<FieldDef<{ total: number }>["requires"]>>().toEqualTypeOf<"read" | "write" | "approve">()

defineAction({ id: "orders.approve", requires: Op.approve, run: () => Promise.resolve() })
defineAction({ id: "orders.ping", requires: false, run: () => Promise.resolve() })
// @ts-expect-error -- "export" isn't one of the registered operations
defineAction({ id: "orders.export", requires: "export", run: () => Promise.resolve() })
