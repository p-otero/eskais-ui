import { describe, expect, expectTypeOf, test } from "vitest"
import { z } from "zod/mini"

import {
  type CreateInput,
  data,
  defineApp,
  defineResource,
  defineValues,
  memoryService,
  type Row,
} from "../../src/index.ts"
import { openApiDocument } from "../../src/openapi/index.ts"
import { seenRecord } from "../../src/resource/seen-record.ts"
import { validate } from "../../src/resource/schema.ts"
import { choice, number, relation, text } from "../field/shown-fields.ts"

const callContext = () => ({ signal: new AbortController().signal })

const level = defineValues({ admin: "Admin", viewer: "Viewer" })

const roles = defineResource("named-roles", {
  one: "Role",
  other: "Roles",
  id: "code",
  service: memoryService({
    rows: [
      { code: "007", name: "Agent", level: "viewer" },
      { code: "ADMIN", name: "Administrator", level: "admin" },
    ],
  }),
  title: (row) => row.name,
  fields: {
    code: text({ label: "Code", readOnly: false, required: true, minLength: 3 }),
    name: text({ label: "Name", required: true }),
    level: choice(level, { label: "Level", required: true }),
  },
})

const seats = defineResource("named-seats", {
  one: "Seat",
  other: "Seats",
  id: (row) => `${row.room}-${String(row.number)}`,
  service: memoryService({ rows: [{ room: "A", number: 7 }] }),
  title: (row) => row.room,
  fields: { room: text({ label: "Room", required: true }), number: number({ label: "Number", required: true }) },
})

const users = defineResource("named-users", {
  one: "User",
  other: "Users",
  service: memoryService({ rows: [{ id: 1, role: { code: "007", name: "Agent" } }] }),
  title: (row) => row.role.name,
  fields: { id: data(z.number()), role: relation(() => roles, { label: "Role", show: "name", required: true }) },
})

describe("a resource whose id isn't called `id`", () => {
  test("is named by the field `id` says, in its types and its addresses", () => {
    expectTypeOf(roles.idOf).returns.toEqualTypeOf<string>()
    expectTypeOf<Row<typeof roles>>().toEqualTypeOf<{ code: string; name: string; level: "admin" | "viewer" }>()
    expect(roles.idOf({ code: "007", name: "Agent", level: "viewer" })).toBe("007")
    expect(roles.parseId("007")).toBe("007")
    expect(roles.paths.detail("007")).toBe("/named-roles/007")
  })

  test("or by a function, for an id made of several fields", () => {
    expectTypeOf(seats.idOf).returns.toEqualTypeOf<string>()
    expect(seats.idOf({ room: "A", number: 7 })).toBe("A-7")
    expect(seats.idField).toBeUndefined()
  })

  test("fails to compile when neither a field nor the option names it", () => {
    const service = memoryService(z.object({ code: z.string() }))
    const fields = { code: text() }
    // @ts-expect-error neither an `id` field nor the option
    const none = defineResource("named-none", { one: "A", other: "B", service, title: (row) => row.code, fields })
    // @ts-expect-error `cod` isn't one of its fields
    const wrong = defineResource("named-wrong", { one: "A", other: "B", id: "cod", service, title: () => "", fields })
    expect([none.idField, wrong.idField]).toEqual(["id", "cod"])
  })

  test("a relation to it carries its own key, and reads its id from there", async () => {
    expectTypeOf<Row<typeof users>["role"]>().toEqualTypeOf<{ code: string; name: string }>()
    expectTypeOf<CreateInput<typeof users>["role"]>().toEqualTypeOf<string>()
    const row = { id: 1, role: { code: "007", name: "Agent" } }
    expect(await validate(users.schema, row)).toEqual({ value: row })
    expect((await validate(users.schema, { id: 1, role: { id: "007", name: "Agent" } })).issues).toHaveLength(1)
    expect(seenRecord(users, row, null)).toMatchObject({ role: { code: "007", name: "Agent" } })
  })

  test("the contract types its address by that field", () => {
    const { paths } = openApiDocument(defineApp({ resources: [roles, users] }))
    const address = Object.entries(paths ?? {}).find(([path]) => path.includes("named-roles/{"))
    expect(JSON.stringify(address?.[1])).toContain('"type":"string"')
  })
})

describe("memoryService in a resource", () => {
  test("holds the records its fields say, by their id", async () => {
    expect(await roles.service.get("007", callContext())).toMatchObject({ name: "Agent" })
    expect(await roles.service.getMany!(["ADMIN"], callContext())).toHaveLength(1)
    expect(await seats.service.get("A-7", callContext())).toEqual({ room: "A", number: 7 })
  })

  test("refuses what they don't take", async () => {
    await expect(roles.service.update("007", { code: "1" }, callContext())).resolves.toMatchObject({ code: "007" })
    await expect(
      roles.service.create({ code: "X", name: "Short", level: level.values.viewer }, callContext()),
    ).rejects.toMatchObject({ kind: "validation" })
  })

  test("makes its rows from them", async () => {
    const made = defineResource("named-made", {
      one: "Role",
      other: "Roles",
      service: memoryService({ count: 4 }),
      title: (row) => row.name,
      fields: { id: data(z.number()), name: text({ required: true }) },
    })
    const query = { filter: {}, sort: [], size: 10, position: { page: 1 } }
    const { items } = await made.service.list(query, callContext())
    expect(items.map((row) => row.id)).toEqual([1, 2, 3, 4])
    expect(items.every((row) => row.name !== "")).toBe(true)
  })

  test("rows of another shape don't compile", () => {
    const shape = defineResource("named-shape", {
      one: "Role",
      other: "Roles",
      // @ts-expect-error a level its field doesn't have
      service: memoryService({ rows: [{ id: 1, level: "owner" }] }),
      title: () => "",
      fields: { id: data(z.number()), level: choice(level) },
    })
    const short = defineResource("named-short", {
      one: "Role",
      other: "Roles",
      // @ts-expect-error a row without its required name
      service: memoryService({ rows: [{ id: 1 }] }),
      title: () => "",
      fields: { id: data(z.number()), name: text({ required: true }) },
    })
    expect([shape.idField, short.idField]).toEqual(["id", "id"])
  })

  test("without a resource says where to write it", async () => {
    const alone = memoryService<{ id: number }, number>()
    await expect(alone.get(1, callContext())).rejects.toThrow("write it in a resource")
  })
})
