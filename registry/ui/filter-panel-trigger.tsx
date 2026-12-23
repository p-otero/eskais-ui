"use client"

import { SlidersHorizontalIcon } from "lucide-react"
import type { ReactNode, Ref } from "react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"

/** The panel's title, and its trigger's text without `children`. */
const filterPanelTitle = "Filters"

type FilterPanelTriggerProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** How many filters apply, shown beside the label. */
  count?: number
  ref?: Ref<HTMLButtonElement>
  /** Shows only the icon, with this name, and a mark while a filter applies: for a row with no room for the text. */
  iconLabel?: string
  children?: ReactNode
  className?: string
}

function FilterPanelTrigger({
  open,
  onOpenChange,
  count = 0,
  ref,
  iconLabel,
  children,
  className,
}: FilterPanelTriggerProps) {
  if (iconLabel !== undefined)
    return (
      <Button
        ref={ref}
        variant="outline"
        size="icon"
        aria-label={count > 0 ? `${iconLabel} (${String(count)})` : iconLabel}
        aria-expanded={open}
        render={(part) => <button {...part} data-slot="filter-panel-trigger" />}
        onClick={() => {
          onOpenChange(!open)
        }}
        className={className}
      >
        <SlidersHorizontalIcon />
        {/* oxlint-disable-next-line p-otero/spacing-tokens -- a mark inside the icon button's corner */}
        {count > 0 && <span aria-hidden="true" className="absolute end-1 top-1 size-2 rounded-full bg-primary" />}
      </Button>
    )
  return (
    <Button
      ref={ref}
      variant="outline"
      aria-expanded={open}
      render={(part) => <button {...part} data-slot="filter-panel-trigger" />}
      onClick={() => {
        onOpenChange(!open)
      }}
      className={className}
    >
      <SlidersHorizontalIcon />
      {children ?? filterPanelTitle}
      {count > 0 && " "}
      {count > 0 && (
        <Badge variant="secondary" className="tabular-nums">
          {count}
        </Badge>
      )}
    </Button>
  )
}

export { filterPanelTitle, FilterPanelTrigger }
export type { FilterPanelTriggerProps }
