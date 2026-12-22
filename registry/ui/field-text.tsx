import { ColumnKind, FieldKind, textField, withUi } from "@eskais/app-sdk"

import { lazyControl, type FieldCellProps } from "@/components/ui/field-parts"
import { Link } from "@/components/ui/link"

const severalLines: ReadonlySet<FieldKind | undefined> = new Set([FieldKind.textarea, FieldKind.markdown])

function TextCell({ value, text, column }: FieldCellProps<string>) {
  if (column.field === FieldKind.password) return "••••••"
  if (column.kind === ColumnKind.link) return <Link href={value}>{text}</Link>
  return severalLines.has(column.field) ? <span className="whitespace-pre-line">{text}</span> : text
}

/** Text: a line, several, Markdown, an email, an address on the web or a password, as its `format` says. */
export const text = /* @__PURE__ */ withUi(textField, {
  cell: TextCell,
  control: /* @__PURE__ */ lazyControl<string>(() => import("@/components/ui/field-text-control")),
})
