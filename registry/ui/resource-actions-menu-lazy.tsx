"use client"

import { dataLabelsOf } from "@eskais/app-sdk"
import { useLabels } from "@eskais/app-sdk/react"
import { MoreHorizontalIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import type { ResourceActionsMenu, ResourceActionsMenuProps } from "@/components/ui/resource-actions-menu"
import { toast } from "@/components/ui/toast"
import type { LazyModule } from "@/components/ui/use-lazy-module"
import { useLazyTrigger } from "@/components/ui/use-lazy-trigger"

type LazyResourceActionsMenuProps = Omit<ResourceActionsMenuProps, "defaultOpen"> & {
  /** What brings the menu, and what its items open. */
  module: LazyModule<{ ResourceActionsMenu: typeof ResourceActionsMenu }>
}

/** `ResourceActionsMenu` behind a "···" button that's there from the first render, while `module` loads. */
function LazyResourceActionsMenu({ module, ...props }: LazyResourceActionsMenuProps) {
  const labels = useLabels(dataLabelsOf)
  const { loaded, pressed, trigger } = useLazyTrigger(module, {
    opensMenu: true,
    onFailed: () => {
      toast.error(labels.failed)
    },
  })
  if (loaded !== undefined) return <loaded.ResourceActionsMenu {...props} defaultOpen={pressed} />
  return (
    <Button
      variant={props.variant ?? "ghost"}
      size="icon"
      aria-label={props.label}
      aria-haspopup="menu"
      aria-expanded={false}
      {...trigger}
    >
      <MoreHorizontalIcon />
    </Button>
  )
}

export { LazyResourceActionsMenu }
export type { LazyResourceActionsMenuProps }
