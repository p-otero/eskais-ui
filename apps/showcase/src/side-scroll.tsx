import type { ReactNode } from "react"

import { ScrollArea, ScrollAreaScrollbar, ScrollAreaViewport } from "@/components/ui/scroll-area"

function SideScroll({ children }: { children: ReactNode }) {
  return (
    <ScrollArea className="-m-1 min-w-0">
      <ScrollAreaViewport>
        <div className="p-1">{children}</div>
      </ScrollAreaViewport>
      <ScrollAreaScrollbar orientation="horizontal" data-agent-hidden="" />
    </ScrollArea>
  )
}

export { SideScroll }
