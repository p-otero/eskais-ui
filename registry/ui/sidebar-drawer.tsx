"use client"

import { XIcon, PanelLeftIcon } from "lucide-react"
import type { ReactNode } from "react"

import { Drawer, DrawerBackdrop, DrawerClose, DrawerContent, DrawerTitle, DrawerTrigger } from "@/components/ui/drawer"
import { useOpenOnceDrawn } from "@/components/ui/use-lazy-trigger"
import { cn } from "@/lib/utils"

type SidebarDrawerProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  narrowTrigger: boolean | undefined
  labels: { open: string; close: string }
  className: string | undefined
  density: string | undefined
  brand: ReactNode
  label: string | undefined
  /** The sidebar itself, which fills the drawer. */
  children: ReactNode
}

/** A sidebar on a narrow screen: a drawer from the start edge. */
function SidebarDrawer({
  open,
  onOpenChange,
  narrowTrigger,
  labels,
  className,
  density,
  brand,
  label,
  children,
}: SidebarDrawerProps) {
  const isOpen = useOpenOnceDrawn(open)
  return (
    <Drawer side="start" open={isOpen} onOpenChange={onOpenChange}>
      {narrowTrigger && (
        <DrawerTrigger variant="ghost" size="icon" aria-label={labels.open} className={className}>
          <PanelLeftIcon />
        </DrawerTrigger>
      )}
      <DrawerBackdrop />
      <DrawerContent
        data-density={density}
        className="gap-group p-items"
        onClickCapture={(event) => {
          if (event.target instanceof Element && event.target.closest("a[href]")) onOpenChange(false)
        }}
      >
        <div className="flex items-center gap-inline">
          {brand !== undefined && (
            <div data-slot="sidebar-header" className="min-w-0 flex-1">
              {brand}
            </div>
          )}
          <DrawerTitle className={cn("flex-1 truncate px-inset-item text-base", brand !== undefined && "sr-only")}>
            {label}
          </DrawerTitle>
          <DrawerClose variant="ghost" size="icon" aria-label={labels.close}>
            <XIcon />
          </DrawerClose>
        </div>
        {children}
      </DrawerContent>
    </Drawer>
  )
}

export { SidebarDrawer }
export type { SidebarDrawerProps }
