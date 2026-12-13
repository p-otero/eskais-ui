import { Suspense, useRef, type ReactNode } from "react"

import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"

import { useNearViewport } from "../hooks/use-near-viewport"

// Perf: the demo renders once its box nears the viewport, in a box the caller sizes, so nothing moves when it arrives.
function Deferred({ className, children }: { className?: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const near = useNearViewport(box)
  const placeholder = <Skeleton className="size-full" />
  return (
    <div ref={box} data-slot="deferred" className={cn("flex min-w-0", className)}>
      {near ? <Suspense fallback={placeholder}>{children}</Suspense> : placeholder}
    </div>
  )
}

export { Deferred }
