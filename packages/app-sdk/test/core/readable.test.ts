import { expect, test } from "vitest"

import { readable } from "../../src/core/readable.ts"

test("a name from code reads as words, and a short code stays as it is", () => {
  expect(["paid", "inProgress", "on_hold", "not-sent", "createdAt"].map(readable)).toEqual([
    "Paid",
    "In progress",
    "On hold",
    "Not sent",
    "Created at",
  ])
  const codes = ["kg", "EUR", "en-US", "ES", "a4", "Paid", "SO-12", "naïve"]
  expect(codes.map(readable)).toEqual(codes)
})
