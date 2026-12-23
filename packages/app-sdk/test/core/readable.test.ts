import { expect, test } from "vitest"

import { readable, singular } from "../../src/core/readable.ts"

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

test("the singular follows English's rules, and what they don't reach stays as it is", () => {
  const singulars = {
    Orders: "Order",
    "Purchase orders": "Purchase order",
    Countries: "Country",
    Addresses: "Address",
    Boxes: "Box",
    Branches: "Branch",
    Wishes: "Wish",
    Warehouses: "Warehouse",
    Series: "Series",
    News: "News",
    Address: "Address",
    Team: "Team",
    People: "People",
  }
  expect(Object.keys(singulars).map(singular)).toEqual(Object.values(singulars))
})
