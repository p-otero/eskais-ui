import { expect, test } from "vitest"

import { actionFields } from "../../src/action/action-fields.ts"
import { SeriesScope, seriesScopes } from "../../src/entry/features.ts"
import { ChoiceControl, choiceField, defineAction } from "../../src/index.ts"

type Booking = { id: number; seriesId?: string }

const cancel = defineAction<Booking>()({
  id: "bookings.cancel",
  input: {
    scope: choiceField(seriesScopes, {
      label: "Which bookings",
      control: ChoiceControl.radio,
      offered: [SeriesScope.single, SeriesScope.following],
    }),
  },
  hidden: { scope: (_values, { row }) => row?.seriesId === undefined },
  run: (_row, { scope }) => Promise.resolve(scope),
})

const scopeOf = (row: Booking) => actionFields(cancel, { row, session: undefined })[0]!
const isHiddenOn = (row: Booking) => scopeOf(row).hidden({}, { row, values: {}, session: undefined })

test("an action on a series asks how far it reaches with a choice of `seriesScopes`, only for a record in one", () => {
  expect(scopeOf({ id: 1 }).options).toMatchObject([{ value: SeriesScope.single }, { value: SeriesScope.following }])
  expect(isHiddenOn({ id: 1 })).toBe(true)
  expect(isHiddenOn({ id: 1, seriesId: "s1" })).toBe(false)
})
