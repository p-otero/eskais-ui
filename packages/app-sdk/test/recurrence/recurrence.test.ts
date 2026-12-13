import { describe, expect, test } from "vitest"

import es from "../../locales/es.json"
import {
  defineLocale,
  FieldKind,
  seriesScopes,
  httpServiceError,
  RecurrenceFrequency,
  recurrenceDates,
  recurrenceOf,
  SeriesScope,
  seriesConflictsOf,
  seriesCreatedOf,
  seriesScopeField,
  ServiceFailure,
  skipConflicts,
} from "../../src/index.ts"

describe("recurrence", () => {
  test("recurrenceOf keeps a frequency with one end, and nothing else", () => {
    expect(recurrenceOf({ frequency: "weekly", until: "2026-12-31", count: 3, interval: 1 })).toEqual({
      frequency: RecurrenceFrequency.weekly,
      until: "2026-12-31",
    })
    expect(recurrenceOf({ frequency: "daily", count: 3, interval: 2 })).toEqual({
      frequency: RecurrenceFrequency.daily,
      interval: 2,
      count: 3,
    })
    expect(recurrenceOf({ frequency: "daily" })).toBeUndefined()
    expect(recurrenceOf({ frequency: "hourly", count: 2 })).toBeUndefined()
    expect(recurrenceOf(undefined)).toBeUndefined()
  })

  test("recurrenceDates walks from the first day by count or up to until", () => {
    expect(recurrenceDates("2026-12-28", { frequency: "daily", count: 3 })).toEqual([
      "2026-12-28",
      "2026-12-29",
      "2026-12-30",
    ])
    expect(recurrenceDates("2026-12-01T09:30:00Z", { frequency: "weekly", until: "2026-12-22" })).toEqual([
      "2026-12-01",
      "2026-12-08",
      "2026-12-15",
      "2026-12-22",
    ])
    expect(recurrenceDates("2026-12-01", { frequency: "weekly", interval: 2, count: 2 })).toEqual([
      "2026-12-01",
      "2026-12-15",
    ])
    expect(recurrenceDates("2026-01-01", { frequency: "daily", until: "2030-01-01" }, { limit: 5 })).toHaveLength(5)
    expect(recurrenceDates(undefined, { frequency: "daily", count: 2 })).toEqual([])
  })
})

describe("series", () => {
  test("seriesConflictsOf reads the taken dates of a 409", () => {
    const failure = new ServiceFailure(
      httpServiceError(409, {
        message: "Taken",
        conflicts: ["2026-12-08", { start: "2026-12-15T10:00:00Z", reason: "Room booked" }, "nope"],
      }),
    )
    expect(seriesConflictsOf(failure)).toEqual([{ date: "2026-12-08" }, { date: "2026-12-15", reason: "Room booked" }])
    expect(seriesConflictsOf(httpServiceError(409, { message: "Edited" }))).toBeUndefined()
    expect(seriesConflictsOf(httpServiceError(422, { dates: ["2026-12-08"] }))).toBeUndefined()
  })

  test("seriesCreatedOf reads { items, skipped }, never one record", () => {
    expect(seriesCreatedOf({ items: [{ id: 1 }], skipped: ["2026-12-08"] })).toEqual({
      items: [{ id: 1 }],
      skipped: ["2026-12-08"],
    })
    expect(seriesCreatedOf({ items: [{ id: 1 }] })).toEqual({ items: [{ id: 1 }], skipped: [] })
    expect(seriesCreatedOf({ id: 1, date: "2026-12-01" })).toBeUndefined()
  })

  test("skipConflicts sets the flag, or runs the app's own", () => {
    expect(skipConflicts({ date: "2026-12-01" })).toEqual({ date: "2026-12-01", skipConflicts: true })
    expect(skipConflicts({}, "force")).toEqual({ force: true })
    expect(skipConflicts({ a: 1 }, (body) => ({ ...body, mode: "available" }))).toEqual({ a: 1, mode: "available" })
  })

  test("seriesScopeField offers radios only for a record in a series", () => {
    const field = seriesScopeField<{ seriesId?: string }>({ inSeries: (row) => row.seriesId !== undefined })
    expect(field.as).toBe(FieldKind.radio)
    expect(field.values?.list).toEqual([SeriesScope.single, SeriesScope.following])
    const hidden = field.hidden
    if (hidden === undefined || hidden === true || hidden === false) throw new Error("hidden is a rule")
    expect(hidden({}, { row: { seriesId: "s" }, session: undefined })).toBe(false)
    expect(hidden({}, { row: {}, session: undefined })).toBe(true)
    expect(hidden({}, { row: undefined, session: undefined })).toBe(true)
    const spanish = defineLocale("es", { base: es })
    expect(field.values?.in(spanish).options()).toEqual([
      { value: SeriesScope.single, label: "Solo esta" },
      { value: "following", label: "Esta y las siguientes" },
    ])
    expect(seriesScopes.in(spanish).label(SeriesScope.all)).toBe("Toda la serie")
  })
})
