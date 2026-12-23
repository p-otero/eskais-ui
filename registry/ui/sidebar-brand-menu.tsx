"use client"

import type { ReactNode } from "react"

import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { useMenuOnArrival } from "@/components/ui/use-menu-on-arrival"

type BrandMenuProps = {
  name: string | undefined
  rail: boolean
  className: string
  content: ReactNode
  menu: ReactNode
  /** Opens as it mounts, for the press that brought it. */
  defaultOpen?: boolean
}

/** A sidebar brand that opens its switcher. */
function BrandMenu({ name, rail, className, content, menu, defaultOpen = false }: BrandMenuProps) {
  const controller = useMenuOnArrival(defaultOpen)
  return (
    <DropdownMenu controller={controller}>
      <DropdownMenuTrigger
        variant="ghost"
        aria-label={name}
        tooltip={rail ? { content: name, side: "end" } : false}
        className={className}
        render={(part) => <button {...part} data-slot="sidebar-brand" />}
      >
        {content}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side={rail ? "end" : "bottom"}
        align="start"
        className="min-w-(--anchor-width) narrow:min-w-56"
      >
        {menu}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export { BrandMenu }
export type { BrandMenuProps }
