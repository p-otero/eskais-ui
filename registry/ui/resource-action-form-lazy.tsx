"use client"

import { LazyPart } from "@/components/ui/lazy-part"
import type { ActionFormDialogProps } from "@/components/ui/resource-action-form"
import { LoadStart, lazyModule } from "@/components/ui/use-lazy-module"

const formModule = lazyModule(() => import("@/components/ui/resource-action-form"), { start: LoadStart.idle })

/** `ActionFormDialog`, loaded beside the first screen instead of before it. */
function LazyActionFormDialog<T, I, R, E extends string | number = never>(props: ActionFormDialogProps<T, I, R, E>) {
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
