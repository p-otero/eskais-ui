"use client"

import { LazyPart } from "@/components/ui/lazy-part"
import type { ResourceFormProps } from "@/components/ui/resource-form"
import { lazyModule } from "@/components/ui/use-lazy-module"

const formModule = lazyModule(() => import("@/components/ui/resource-form"))

/** `ResourceForm`, loaded beside the first screen instead of before it, for a page that opens it later. */
function LazyResourceForm<T, Id, F, Create = Partial<T>>(props: ResourceFormProps<T, Id, F, Create>) {
  const { trigger, open, onOpenChange } = props
  return (
    <LazyPart module={formModule} trigger={trigger} open={open} onOpenChange={onOpenChange}>
      {({ ResourceForm }, dialog) => <ResourceForm {...props} {...dialog} />}
    </LazyPart>
  )
}

export { LazyResourceForm }
