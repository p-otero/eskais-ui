"use client"

import { LazyPart } from "@/components/ui/lazy-part"
import type { ActionFormDialogProps } from "@/components/ui/resource-action-form"
import { lazyModule } from "@/components/ui/use-lazy-module"

const formModule = lazyModule(() => import("@/components/ui/resource-action-form"))

/** `ActionFormDialog`, loaded beside the first screen instead of before it. */
function LazyActionFormDialog(props: ActionFormDialogProps) {
  const { trigger, triggerVariant, open, onOpenChange } = props
  return (
    <LazyPart
      module={formModule}
      trigger={trigger}
      triggerVariant={triggerVariant}
      open={open}
      onOpenChange={onOpenChange}
    >
      {({ ActionFormDialog }, dialog) => <ActionFormDialog {...props} {...dialog} />}
    </LazyPart>
  )
}

export { LazyActionFormDialog }
