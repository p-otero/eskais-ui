import { ScrollArea, ScrollAreaScrollbar, ScrollAreaViewport } from "@/components/ui/scroll-area"

function AgentOutput({ children }: { children: string }) {
  return (
    <div className="w-full overflow-hidden rounded-md bg-muted text-xs">
      <ScrollArea>
        <ScrollAreaViewport className="max-h-64">
          <pre className="w-fit p-3" aria-label="Agent output">
            {children}
          </pre>
        </ScrollAreaViewport>
        <ScrollAreaScrollbar data-agent-hidden="" />
        <ScrollAreaScrollbar orientation="horizontal" data-agent-hidden="" />
      </ScrollArea>
    </div>
  )
}

export { AgentOutput }
