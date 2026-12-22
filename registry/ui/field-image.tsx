import { ColumnKind, imageField, withUi } from "@eskais/app-sdk"

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { fileOf } from "@/components/ui/field-file-reference"
import { lazyControl, type FieldCellProps } from "@/components/ui/field-parts"

function Thumbnail({ value }: { value: unknown }) {
  const image = fileOf(value)
  if (image?.url === undefined) return image?.name
  return (
    <img
      data-slot="resource-cell-image"
      src={image.url}
      alt={image.name}
      width={32}
      height={32}
      className="size-8 rounded-control object-cover"
    />
  )
}

function ImageCell({ value, text, column }: FieldCellProps) {
  if (column.kind === ColumnKind.avatar) {
    const url = fileOf(value)?.url
    return (
      <Avatar size="sm">
        {url === undefined ? null : <AvatarImage src={url} alt="" />}
        <AvatarFallback>{url === undefined ? text.slice(0, 1).toLocaleUpperCase() : null}</AvatarFallback>
      </Avatar>
    )
  }
  if (!Array.isArray(value)) return <Thumbnail value={value} />
  return (
    <span className="flex flex-wrap gap-inline">
      {value.map((image, index) => (
        // oxlint-disable-next-line react/no-array-index-key -- two references to one image are two entries of the list
        <Thumbnail key={index} value={image} />
      ))}
    </span>
  )
}

/** A stored image, as a thumbnail or an avatar. */
export const image = /* @__PURE__ */ withUi(imageField, {
  cell: ImageCell,
  control: /* @__PURE__ */ lazyControl(() => import("@/components/ui/field-file-control")),
})
