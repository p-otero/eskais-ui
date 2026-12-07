/** One sheet as text: `rows[r][c]` is what the cell shows, `""` when empty; rows can be shorter than `columns`. */
type SheetGrid = { rows: readonly (readonly string[])[]; columns: number }

/** A workbook's sheets in order; `grid` reads one by its index. A CSV is one sheet with an empty name. */
type SheetBook = { sheets: readonly string[]; grid: (index: number) => SheetGrid }

/** Why a file couldn't be read as a sheet: damaged, encrypted, or not what its name says. */
class SheetReadError extends Error {
  override name = "SheetReadError"
}

export { SheetReadError }
export type { SheetBook, SheetGrid }
