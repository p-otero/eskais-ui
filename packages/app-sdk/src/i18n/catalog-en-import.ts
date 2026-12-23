import { icuEnglish } from "./icu-english.ts"

/** The part of the catalog importing records words: `importLabelsOf`. */
export const importEn = /* @__PURE__ */ icuEnglish({
  importTitle: "Import {other}",
  importTool: "{Other} import",
  importNoRows: "The file has no rows under its header.",
  columnField: "Field for {column}",
  skipColumn: "Don't import",
  importReady: "{valid} {valid, plural, one {row} other {rows}} ready, {invalid} with errors",
  importPlanned: "{created} to create, {updated} to update",
  importRows: "Import {count} {count, plural, one {row} other {rows}}",
  downloadErrors: "Download rows with errors",
  importing: "Imported {done} of {total}",
  importSummary: "{cancelled, select, yes {Stopped. } other {}}{created} created, {updated} updated, {failed} failed.",
  importLeftOut: "{count} {count, plural, one {value} other {values}} left out",
  importLeftOutOf:
    "{field}: {count} {count, plural, one {value} other {values}} left out, since the rest of the row hides the field. Rows: {lines}",
  line: "Row",
  errorColumn: "Error",
  importUnreadable: "This file can't be read. Choose a CSV or Excel (.xlsx) file.",
  sheet: "Sheet",
})
