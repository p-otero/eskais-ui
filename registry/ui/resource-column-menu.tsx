"use client"

import { type ResolvedColumn, type View } from "@eskais/app-sdk"
import { dataLabelsOf } from "@eskais/app-sdk"
import { useLabels } from "@eskais/app-sdk/react"
import { Columns3Icon } from "lucide-react"

import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItemIndicator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { useMenuOnArrival } from "@/components/ui/use-menu-on-arrival"

type ResourceColumnMenuProps<T, Id, F> = {
  view: View<T, F, Id>
  columns: readonly ResolvedColumn<T>[]
  visible: readonly string[]
  /** Opens as it mounts, for the press that brought it. */
  defaultOpen?: boolean
}

/** The menu that shows and hides a table's columns: `ResourceTable`'s `columnMenu`. */
function ResourceColumnMenu<T, Id, F>({
  view,
  columns,
  visible,
  defaultOpen = false,
}: ResourceColumnMenuProps<T, Id, F>) {
  const controller = useMenuOnArrival(defaultOpen)
  const labels = useLabels(dataLabelsOf)
  return (
    <DropdownMenu controller={controller}>
      <DropdownMenuTrigger variant="outline" size="icon" aria-label={labels.columns}>
        <Columns3Icon />
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        {columns.map((column) => (
          <DropdownMenuCheckboxItem
            key={column.key}
            value={column.key}
            checked={visible.includes(column.key)}
            onCheckedChange={(checked) => {
              view.setColumns(
                columns
                  .map((entry) => entry.key)
                  .filter((key) => (key === column.key ? checked : visible.includes(key))),
              )
            }}
          >
            <DropdownMenuItemIndicator />
            {column.label}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export { ResourceColumnMenu }
export type { ResourceColumnMenuProps }
