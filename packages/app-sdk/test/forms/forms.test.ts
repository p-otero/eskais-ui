import { describe, expect, test } from "vitest"

import { fieldErrorsByPath, fieldPathOf, rowErrorsOf } from "../../src/forms/field-path.ts"
import { httpServiceError, quantityTimes } from "../../src/index.ts"
import { linesTotal, moveItem } from "../../src/forms/lines.ts"

const springOrder = {
  errors: [
    { entity: "PurchaseOrder", property: "lines", message: "Add at least one line." },
    {
      entity: "PurchaseOrder",
      property: "lines[2].quantity",
      invalidValue: 0,
      message: "Quantity must be at least 1.",
    },
    { entity: "PurchaseOrder", property: "lines[0].productId", message: "Choose a product." },
  ],
}

describe("field paths", () => {
  test("Spring's brackets, dots and JSON pointers read the same", () => {
    expect(fieldPathOf("lines[2].quantity")).toBe("lines.2.quantity")
    expect(fieldPathOf("lines.2.quantity")).toBe("lines.2.quantity")
    expect(fieldPathOf("/lines/2/quantity")).toBe("lines.2.quantity")
    expect(fieldPathOf('address["street"]')).toBe("address.street")
    expect(fieldPathOf("email")).toBe("email")
  })

  test("a Spring 400's nested errors key a form's fields in dot form, the first message per field", () => {
    const error = httpServiceError(400, springOrder)
    expect(fieldErrorsByPath(error.fields)).toEqual({
      lines: "Add at least one line.",
      "lines.2.quantity": "Quantity must be at least 1.",
      "lines.0.productId": "Choose a product.",
    })
    expect(
      fieldErrorsByPath([...(error.fields ?? []), { path: "lines.2.quantity", message: "Second." }]),
    ).toMatchObject({ "lines.2.quantity": "Quantity must be at least 1." })
  })

  test("errors under a collection come back by the row's index; others are left out", () => {
    const failure = httpServiceError(400, {
      errors: [
        { property: "rows[2].sku", message: "SKU appears more than once in the file." },
        { property: "rows.0.name", message: "Name is required." },
        { property: "rows[1]", message: "Row is empty." },
        { property: "rowsTotal", message: "Not a row." },
        { property: "rows", message: "The file must have from 1 to 1000 products." },
      ],
    })
    expect(rowErrorsOf(failure.fields, "rows")).toEqual([
      { index: 2, field: "sku", message: "SKU appears more than once in the file." },
      { index: 0, field: "name", message: "Name is required." },
      { index: 1, field: "", message: "Row is empty." },
    ])
  })
})

describe("lines", () => {
  test("moving an item returns a copy, and an index out of range changes nothing", () => {
    const list = ["a", "b", "c"]
    expect(moveItem(list, 0, 2)).toEqual(["b", "c", "a"])
    expect(moveItem(list, 2, 1)).toEqual(["a", "c", "b"])
    expect(moveItem(list, 3, 0)).toEqual(list)
    expect(list).toEqual(["a", "b", "c"])
  })

  test("the total sums each line's amount, a half-typed line counting as 0", () => {
    const lines = [
      { quantity: 2, unitCost: 1.5 },
      { quantity: 3, unitCost: "x" },
      { quantity: 4, unitCost: 0.25 },
    ]
    expect(linesTotal(lines, quantityTimes("unitCost"))).toBe(4)
    expect(linesTotal([], quantityTimes("unitCost"))).toBe(0)
  })
})
