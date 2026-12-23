import { describe, expect, expectTypeOf, test } from "vitest"
import { z } from "zod"

import { booleanParam, defineUrlState, enumParam, numberParam, textListParam, textParam } from "../../src/index.ts"
import { enumListParam, UrlParamOrder } from "../../src/navigation/url-params.ts"

const View = { tasks: "tasks", board: "board", calendar: "calendar" } as const
const VIEWS = Object.values(View)
const Status = { open: "open", done: "done" } as const

const board = defineUrlState({
  view: enumParam(VIEWS, View.tasks),
  project: textParam(),
  page: numberParam(1, { min: 1, integer: true }),
  archived: booleanParam(),
  status: enumListParam(Object.values(Status)),
  tags: textListParam([], { join: "," }),
})

describe("defineUrlState with params", () => {
  test("types each value from its param", () => {
    expectTypeOf(board.defaults()).toEqualTypeOf<{
      view: (typeof View)[keyof typeof View]
      project: string | null
      page: number
      archived: boolean
      status: readonly (typeof Status)[keyof typeof Status][]
      tags: readonly string[]
    }>()
    expect(board.defaults()).toEqual({
      view: View.tasks,
      project: null,
      page: 1,
      archived: false,
      status: [],
      tags: [],
    })
  })

  test("reads each param, and a value it doesn't hold reads as its default", () => {
    expect(board.parse("?view=board&project=apollo&page=3&archived=1&status=open&status=lost&tags=a,b")).toEqual({
      view: View.board,
      project: "apollo",
      page: 3,
      archived: true,
      status: [Status.open],
      tags: ["a", "b"],
    })
    expect(board.parse("?view=gantt&page=0&archived=maybe&project=")).toEqual(board.defaults())
    expect(board.parse("?page=2.5").page).toBe(1)
    expect(board.parse({ view: "calendar", tags: ["x", "y"] })).toMatchObject({ view: View.calendar, tags: ["x", "y"] })
  })

  test("write keeps each param where the URL had it and leaves defaults out", () => {
    const search = "?project=apollo&tab=2&view=board&page=2"
    const values = board.parse(search)
    expect(board.write({ ...values, page: 3 }, search)).toBe("?project=apollo&tab=2&view=board&page=3")
    expect(board.write({ ...values, view: View.tasks }, search)).toBe("?project=apollo&tab=2&page=2")
    expect(board.write({ ...values, archived: true, tags: ["a", "b"] }, search)).toBe(
      "?project=apollo&tab=2&view=board&page=2&archived=1&tags=a%2Cb",
    )
    expect(board.write(board.defaults(), search)).toBe("?tab=2")
  })

  test("a list writes one param per value unless joined", () => {
    expect(board.write({ ...board.defaults(), status: [Status.open, Status.done] })).toBe("?status=open&status=done")
  })

  test("a value set from code that the param doesn't hold writes its default", () => {
    const wrong = { ...board.defaults(), page: -4, view: "gantt" }
    // @ts-expect-error -- "gantt" isn't a view
    expect(board.write(wrong, "?view=board")).toBe("")
  })

  test("declared order rewrites the changed params after the others, as a schema state does", () => {
    const state = defineUrlState({ view: enumParam(VIEWS, View.tasks) }, { order: UrlParamOrder.declared })
    expect(state.write({ view: View.board }, "?view=calendar&tab=2")).toBe("?tab=2&view=board")
  })

  test("a name, a key prefix, omitDefault and boolean words", () => {
    const state = defineUrlState(
      {
        query: textParam("", { name: "q" }),
        past: booleanParam(false, { on: "yes", off: "no", omitDefault: false }),
      },
      { key: "orders" },
    )
    expect(state.parse("?orders.q=acme&orders.past=yes")).toEqual({ query: "acme", past: true })
    expect(state.write({ query: "", past: false })).toBe("?orders.past=no")
  })

  test("its schema checks a value from anywhere like the URL does", async () => {
    const result = await board.schema["~standard"].validate({ view: "gantt", page: 4 })
    expect(result).toEqual({ value: { ...board.defaults(), page: 4 } })
  })

  test("a schema state keeps each param's place with order kept", () => {
    const state = defineUrlState(z.object({ view: z.enum(VIEWS).default(View.tasks), q: z.string().optional() }), {
      order: UrlParamOrder.kept,
    })
    expect(state.write({ view: View.board, q: "x" }, "?view=calendar&tab=2")).toBe("?view=board&tab=2&q=x")
    expect(
      defineUrlState(z.object({ view: z.enum(VIEWS).default(View.tasks) })).write(
        { view: View.board },
        "?view=calendar&tab=2",
      ),
    ).toBe("?tab=2&view=board")
  })
})
