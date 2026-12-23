"use client"

import { MenuTrigger } from "@ui-sdk/react/menu"
import { PopoverTrigger } from "@ui-sdk/react/popover"
import type { ComponentProps, ReactNode, Ref } from "react"

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem } from "@/components/ui/dropdown-menu"
import { FilterBarButton } from "@/components/ui/filter-bar"
import { FilterField, loadFilterControls } from "@/components/ui/filter-field"
import { Popover, PopoverContent } from "@/components/ui/popover"
import { useOpenOnceDrawn } from "@/components/ui/use-lazy-trigger"
import { useMenuOnArrival } from "@/components/ui/use-menu-on-arrival"

type FilterChipEditorProps = ComponentProps<typeof FilterField> & {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The chip's button. */
  trigger: ComponentProps<typeof FilterBarButton> & { "data-active"?: "" | undefined }
}

/** A chip's button and the popover its field is edited in. */
function FilterChipEditor({ open, onOpenChange, trigger, ...field }: FilterChipEditorProps) {
  const shown = useOpenOnceDrawn(open)
  return (
    <Popover open={shown} onOpenChange={onOpenChange}>
      <FilterBarButton {...trigger} render={<PopoverTrigger />} />
      <PopoverContent align="start" className="w-80">
        <FilterField {...field} />
      </PopoverContent>
    </Popover>
  )
}

type FilterAddMenuProps = {
  defaultOpen: boolean
  onAdd: (key: string) => void
  items: readonly { value: string; label: ReactNode }[]
  /** The button's. */
  children: ReactNode
  buttonRef: Ref<HTMLButtonElement>
}

/** The "Add filter" menu of a schema with more filters than fit as a button each. */
function FilterAddMenu({ defaultOpen, onAdd, items, children, buttonRef }: FilterAddMenuProps) {
  const controller = useMenuOnArrival(defaultOpen)
  return (
    <DropdownMenu controller={controller} onAction={onAdd}>
      <FilterBarButton ref={buttonRef} render={<MenuTrigger />} variant="ghost">
        {children}
      </FilterBarButton>
      <DropdownMenuContent>
        {items.map(({ value, label }) => (
          <DropdownMenuItem key={value} value={value}>
            {label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export { FilterAddMenu, FilterChipEditor, loadFilterControls }
export type { FilterAddMenuProps, FilterChipEditorProps }
