"use client"

import { useState, type ReactNode } from "react"

import { Button, type ButtonLookProps } from "@/components/ui/button"
import { preloadOn, useLazyModule, type LazyModule } from "@/components/ui/use-lazy-module"

type LazyPartOpen = { open: boolean; onOpenChange: (open: boolean) => void }

type LazyPartProps<Module> = {
  module: LazyModule<Module>
  /** For a dialog. Without it or a `trigger`, the part is drawn in place, and the server's HTML waits for it. */
  open?: boolean
  onOpenChange?: (open: boolean) => void
  /** For a dialog that brings its own trigger: the content of the button that stands in for it until it's here. */
  trigger?: ReactNode
  triggerVariant?: ButtonLookProps["variant"]
  /** Draws the part from its module. Pressed while it loaded, the stand-in trigger has set `open` already. */
  children: (module: Module, dialog: LazyPartOpen) => ReactNode
}

// Spec: without a `<Suspense>` of its own. React moves a large boundary out of line in the server's HTML, so a page read
// without JavaScript had no form; what the server drew waits for its module with the rest of the page.
/**
 * Part of a screen whose module loads beside the first render, not before it (`lazyModule`): nothing until it's here,
 * or a button like its trigger, which opens it as soon as it is. The server's HTML has the part, or that button.
 */
function LazyPart<Module>({
  module,
  trigger,
  triggerVariant = "outline",
  open: openProp,
  onOpenChange,
  children,
}: LazyPartProps<Module>) {
  const loaded = useLazyModule(module, { inHtml: trigger === undefined && openProp !== false })
  const [ownOpen, setOwnOpen] = useState(false)
  const open = openProp ?? ownOpen
  if (open) module.load().catch(() => {})
  const setOpen = (next: boolean) => {
    setOwnOpen(next)
    onOpenChange?.(next)
  }
  if (loaded !== undefined) return children(loaded, { open, onOpenChange: setOpen })
  if (trigger === undefined) return null
  return (
    <Button
      variant={triggerVariant}
      aria-haspopup="dialog"
      aria-expanded={open}
      {...preloadOn(module)}
      onClick={() => {
        setOpen(true)
      }}
    >
      {trigger}
    </Button>
  )
}

export { LazyPart }
export type { LazyPartOpen, LazyPartProps }
