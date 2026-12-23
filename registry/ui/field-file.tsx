import { fileField, withUi } from "@eskais/app-sdk"

import { fileOf } from "@/components/ui/field-file-reference"
import { lazyControl, type FieldCellProps } from "@/components/ui/field-parts"
import { Link } from "@/components/ui/link"

function StoredFile({ value }: { value: unknown }) {
  const file = fileOf(value)
  if (file?.url === undefined) return file?.name
  return (
    <Link href={file.url} fast={false} download={file.name}>
      {file.name}
    </Link>
  )
}

function FileCell({ value }: FieldCellProps) {
  if (!Array.isArray(value)) return <StoredFile value={value} />
  return (
    <span className="flex flex-wrap gap-inline">
      {value.map((file, index) => (
        // oxlint-disable-next-line react/no-array-index-key -- two references to one file are two entries of the list
        <StoredFile key={index} value={file} />
      ))}
    </span>
  )
}

/** A stored file, or several, to download. */
export const file = /* @__PURE__ */ withUi(fileField, {
  cell: FileCell,
  control: /* @__PURE__ */ lazyControl(() => import("@/components/ui/field-file-control")),
})
