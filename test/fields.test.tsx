import { readFileSync } from "node:fs"

import {
  ColumnKind,
  dataLabelsOf,
  FieldKind,
  JsonType,
  memoryRouter,
  numberField,
  textField,
  withUi,
  type ResolvedColumn,
  type ResolvedField,
} from "@eskais/app-sdk"
import { DataLayer, useLabels } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test, vi } from "vitest"
import { z } from "zod"

import { controlOf, lazyControl, type FieldControlModule, type FieldControlProps } from "@/components/ui/field-parts"
import { choice, color, date, duration, flag, money, number, tags, text } from "@/components/ui/fields"
import { FilterField } from "@/components/ui/filter-field"
import { Form } from "@/components/ui/form"
import { FormActions } from "@/components/ui/form-actions"
import { renderCell } from "@/components/ui/resource-cell"
import { ResourceCellChoice } from "@/components/ui/resource-cell-choice"
import { ResourceFields } from "@/components/ui/resource-fields"

afterEach(cleanup)

type Row = Record<string, unknown>

const fieldOf = (key: string, kind: FieldKind, ui: ResolvedField<Row>["ui"], more: Partial<ResolvedField<Row>> = {}) =>
  ({
    key,
    label: key,
    kind,
    required: false,
    multiple: false,
    readOnly: () => false,
    hidden: () => false,
    colSpan: 1,
    ui,
    ...more,
  }) satisfies ResolvedField<Row>

const columnOf = (kind: ColumnKind, ui: ResolvedColumn<Row>["ui"], more: Partial<ResolvedColumn<Row>> = {}) =>
  ({ key: "value", label: "Value", kind, hidden: false, ui, ...more }) satisfies ResolvedColumn<Row>

function Layer({ children }: { children: ReactNode }) {
  return (
    <DataLayer client={new QueryClient()} router={memoryRouter("/")} locale="en">
      {children}
    </DataLayer>
  )
}

function renderForm(fields: readonly ResolvedField<Row>[], values: Row = {}) {
  const saved = vi.fn()
  render(
    <Layer>
      <Form schema={z.record(z.string(), z.unknown())} defaultValues={values} onSubmit={saved}>
        <ResourceFields fields={fields} context={{ row: undefined }} />
        <FormActions labels={{ submit: "Save", pending: "Saving" }} />
      </Form>
    </Layer>,
  )
  return saved
}

const submitted = async (saved: ReturnType<typeof vi.fn>) => {
  fireEvent.click(screen.getByRole("button", { name: "Save" }))
  await waitFor(() => {
    expect(saved).toHaveBeenCalled()
  })
  return saved.mock.calls[0]?.[0] as Row
}

function RatingControl({ value, onChange, disabled }: FieldControlProps<number>) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => {
        onChange((value ?? 0) + 1)
      }}
    >
      {`Rating ${String(value)}`}
    </button>
  )
}

const filter = () => "filtered here"

describe("a form", () => {
  test("draws each field with the control it brought and saves what it holds", async () => {
    const saved = renderForm(
      [
        fieldOf("name", FieldKind.text, text().ui),
        fieldOf("total", FieldKind.currency, money().ui, { minorUnits: true, currency: "EUR" }),
        fieldOf("size", FieldKind.radio, choice([]).ui, {
          valueType: JsonType.integer,
          options: [
            { value: "1", label: "Small" },
            { value: "2", label: "Large" },
          ],
        }),
        fieldOf("days", FieldKind.checkbox, choice([], { multiple: true }).ui, {
          multiple: true,
          options: [
            { value: "mon", label: "Monday" },
            { value: "tue", label: "Tuesday" },
          ],
        }),
        fieldOf("active", FieldKind.switch, flag().ui),
        fieldOf("length", FieldKind.duration, duration().ui, { valueType: JsonType.string }),
      ],
      { name: "Ada", total: 1234, size: 1, days: ["mon"], active: false, length: "PT1M" },
    )
    const total = screen.getByLabelText("total")
    expect(total).toHaveProperty("value", "12.34")
    fireEvent.input(screen.getByLabelText("name"), { target: { value: "Grace" } })
    fireEvent.input(total, { target: { value: "20.5" } })
    fireEvent.click(screen.getByRole("radio", { name: "Large" }))
    fireEvent.click(screen.getByRole("checkbox", { name: "Tuesday" }))
    fireEvent.click(screen.getByRole("switch", { name: "active" }))
    const length = screen.getByLabelText("length")
    fireEvent.input(length, { target: { value: "1:30:00" } })
    fireEvent.blur(length)
    expect(await submitted(saved)).toMatchObject({
      name: "Grace",
      total: 2050,
      size: 2,
      days: ["mon", "tue"],
      active: true,
      length: "PT1H30M",
    })
  })

  test("takes a field's own control, given to its function", async () => {
    const rating = withUi(numberField, {
      cell: () => null,
      control: lazyControl<number>(() => Promise.resolve({ default: RatingControl })),
    })
    const saved = renderForm([fieldOf("stars", FieldKind.number, rating().ui)], { stars: 2 })
    fireEvent.click(await screen.findByRole("button", { name: "Rating 2" }))
    expect(await submitted(saved)).toEqual({ stars: 3 })
  })

  test("keeps the parts of the registry's field that aren't changed", async () => {
    const own = money({ label: "Total" }).ui
    const margin = withUi(money, { cell: () => "drawn here" })
    const { ui, options } = margin({ label: "Margin" })
    expect(options).toEqual({ label: "Margin" })
    expect(ui.cell()).toBe("drawn here")
    expect(ui.control).toBe(own.control)
    expect(margin().ui).toBe(ui)
    expect(money().ui).toBe(own)
    const filtered = withUi(margin, { filter })().ui
    expect(filtered).toEqual({ ...ui, filter })
    expect(withUi(withUi(margin, { filter }), { cell: own.cell })().ui).toEqual({ ...own, filter })
    const saved = renderForm([fieldOf("margin", FieldKind.currency, ui, { minorUnits: true, currency: "EUR" })], {
      margin: 1234,
    })
    expect(screen.getByLabelText("margin")).toHaveProperty("value", "12.34")
    fireEvent.input(screen.getByLabelText("margin"), { target: { value: "20.5" } })
    expect(await submitted(saved)).toEqual({ margin: 2050 })
  })

  test("waits for every control, holding its submit, and says when one can't load", async () => {
    let answer: ((module: FieldControlModule<number>) => void) | undefined
    let refuse: ((error: Error) => void) | undefined
    const load = vi.fn(
      () =>
        new Promise<FieldControlModule<number>>((resolve, reject) => {
          answer = resolve
          refuse = reject
        }),
    )
    const rating = withUi(numberField, { cell: () => null, control: lazyControl(load) })
    const fields = [fieldOf("name", FieldKind.text, text().ui), fieldOf("stars", FieldKind.number, rating().ui)]
    const saved = renderForm(fields, { stars: 2 })

    expect(screen.queryByRole("textbox")).toBeNull()
    expect(screen.getByRole("button", { name: "Save" })).toHaveProperty("disabled", true)
    fireEvent.submit(screen.getByRole("button", { name: "Save" }))

    await act(async () => {
      refuse?.(new Error("offline"))
      await Promise.resolve()
    })
    expect(screen.queryByRole("textbox")).toBeNull()
    fireEvent.click(within(screen.getByRole("alert")).getByRole("button", { name: "Try again" }))
    await act(async () => {
      answer?.({ default: RatingControl })
      await Promise.resolve()
    })
    expect(screen.getByRole("textbox", { name: "name" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Rating 2" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Save" })).toHaveProperty("disabled", false)
    expect(saved).not.toHaveBeenCalled()
    expect(load).toHaveBeenCalledTimes(2)

    cleanup()
    renderForm(fields, { stars: 5 })
    expect(screen.getByRole("button", { name: "Rating 5" })).toBeTruthy()
    expect(load).toHaveBeenCalledTimes(2)
  })

  test("refuses a field without a control, with where to import it from", () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {})
    expect(() => renderForm([fieldOf("name", FieldKind.text, undefined)])).toThrow(/@\/components\/ui\/fields/u)
    expect(controlOf(textField().ui)).toBeUndefined()
    quiet.mockRestore()
  })
})

describe("a cell", () => {
  function Cell({ column, value }: { column: ResolvedColumn<Row>; value: unknown }) {
    const labels = useLabels(dataLabelsOf)
    return (
      <p data-testid="cell">
        {renderCell(column, { value, currency: "USD" }, { labels, reader: { session: undefined }, locale: "en" })}
      </p>
    )
  }

  const cases: readonly [string, ResolvedColumn<Row>, unknown, string][] = [
    ["text", columnOf(ColumnKind.text, text().ui), "Ada", "Ada"],
    ["a password", columnOf(ColumnKind.text, text().ui, { field: FieldKind.password }), "secret", "••••••"],
    ["a number", columnOf(ColumnKind.number, number().ui), 1234.5, "1,234.5"],
    [
      "money in minor units",
      columnOf(ColumnKind.currency, money().ui, { minorUnits: true, currency: "EUR" }),
      1234,
      "€12.34",
    ],
    ["a day", columnOf(ColumnKind.date, date().ui), "2026-12-22", "Dec 22, 2026"],
    ["a duration", columnOf(ColumnKind.text, duration().ui), "PT1H30M", "1:30:00"],
    ["a flag", columnOf(ColumnKind.boolean, flag().ui), false, "No"],
    [
      "a choice",
      columnOf(ColumnKind.status, choice([]).ui, { options: [{ value: "paid", label: "Paid" }] }),
      "paid",
      "Paid",
    ],
    ["an empty value", columnOf(ColumnKind.text, text().ui, { empty: "Unassigned" }), null, "Unassigned"],
    ["a display", columnOf(ColumnKind.text, text().ui, { display: (value) => `Dr ${String(value)}` }), "Ada", "Dr Ada"],
    ["a column no field declared", columnOf(ColumnKind.text, undefined), 12, "12"],
  ]
  test.each(cases)("shows %s", (_name, column, value, shown) => {
    render(<Cell column={column} value={value} />, { wrapper: Layer })
    expect(screen.getByTestId("cell").textContent).toBe(shown)
  })

  test("shows tags and a colour with its value", () => {
    render(
      <>
        <Cell column={columnOf(ColumnKind.tags, tags().ui)} value={["a", "b"]} />
        <Cell column={columnOf(ColumnKind.text, color().ui)} value="#0a7cff" />
      </>,
      { wrapper: Layer },
    )
    const [first, second] = screen.getAllByTestId("cell")
    expect(first?.textContent).toBe("ab")
    expect(second?.textContent).toContain("#0a7cff")
  })
})

test("a table's cell pressed before its control is here opens it once it loads", async () => {
  const module = await controlOf(choice([]).ui)!.load()
  let answer: (() => void) | undefined
  const late = withUi(textField, {
    cell: () => null,
    control: lazyControl(
      () =>
        new Promise<FieldControlModule>((resolve) => {
          answer = () => {
            resolve(module)
          }
        }),
    ),
  })
  const chosen = vi.fn()
  render(
    <ResourceCellChoice
      field={fieldOf("status", FieldKind.select, late().ui, { options: [{ value: "paid", label: "Paid" }] })}
      row={{}}
      value={undefined}
      label="Status, Order 1"
      hint="Press Enter to edit"
      onChoose={chosen}
    >
      Open
    </ResourceCellChoice>,
    { wrapper: Layer },
  )
  fireEvent.click(screen.getByRole("button", { name: /Status, Order 1/u }))
  expect(screen.queryByRole("option")).toBeNull()
  await act(async () => {
    answer?.()
    await Promise.resolve()
  })
  fireEvent.click(await screen.findByRole("option", { name: "Paid" }))
  expect(chosen).toHaveBeenCalledWith({ value: "paid", label: "Paid" })
})

test("a filter takes the control its field brought, under the filter's label", () => {
  const change = vi.fn()
  render(
    <FilterField
      field={{
        kind: "text",
        label: "Rating",
        control: ({ value, onChange }) => (
          <button
            type="button"
            onClick={() => {
              onChange(4)
            }}
          >
            {`At least ${String(value)}`}
          </button>
        ),
      }}
      value={3}
      onValueChange={change}
    />,
  )
  expect(screen.getByText("Rating")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "At least 3" }))
  expect(change).toHaveBeenCalledWith(4)
})

const barrel = readFileSync("registry/ui/fields.ts", "utf8")
const modules = [...barrel.matchAll(/from "@\/components\/ui\/(field-[a-z-]+)"/gu)].map(([, name]) => name!)

test.each(modules)("%s loads on a server, with its control behind an import of its own", (name) => {
  const source = ["ts", "tsx"].flatMap((extension) => {
    try {
      return [readFileSync(`registry/ui/${name}.${extension}`, "utf8")]
    } catch {
      return []
    }
  })[0]!
  expect(source).not.toContain('"use client"')
  // Perf: a bundler drops the fields a screen doesn't use only when their calls are marked pure.
  expect(source).toMatch(/= \/\* @__PURE__ \*\/ withUi\(/u)
  expect(source).toMatch(/control: \/\* @__PURE__ \*\/ lazyControl/u)
  expect(source).not.toMatch(/from "react"|\buse[A-Z]\w*\(/u)
  expect(source).toMatch(/import\("@\/components\/ui\/field-[a-z]+-control"\)/u)
  expect(source).not.toMatch(/from "@\/components\/ui\/field-[a-z]+-control"/u)
})
