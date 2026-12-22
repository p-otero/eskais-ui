import { ArchiveIcon, CopyIcon, Trash2Icon } from "lucide-react"
import type { ReactNode } from "react"

import { Button } from "@/components/ui/button"

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function Labelled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-inline">
      {children}
      <span className="font-mono text-caption text-muted-foreground">{label}</span>
    </div>
  )
}

export default function ButtonDemo() {
  return (
    <div className="flex flex-col items-center gap-group">
      <div className="flex flex-wrap items-start justify-center gap-items">
        <Labelled label="default">
          <Button>Deploy</Button>
        </Labelled>
        <Labelled label="secondary">
          <Button variant="secondary">Preview</Button>
        </Labelled>
        <Labelled label="outline">
          <Button variant="outline">Share</Button>
        </Labelled>
        <Labelled label="ghost">
          <Button variant="ghost">Cancel</Button>
        </Labelled>
        <Labelled label="destructive">
          <Button variant="destructive" data-agent-confirm="Deletes the draft for good">
            Delete
          </Button>
        </Labelled>
        <Labelled label="async onClick">
          <Button onClick={() => wait(1500)} pendingAnnouncement="Saving">
            Save
          </Button>
        </Labelled>
      </div>
      <Labelled label='size="icon", with a tooltip'>
        <div className="flex items-center gap-inline">
          <Button variant="ghost" size="icon" aria-label="Copy link">
            <CopyIcon />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Archive">
            <ArchiveIcon />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Delete"
            tooltip="Moves the draft to the trash"
            data-agent-confirm="Moves the draft to the trash"
          >
            <Trash2Icon />
          </Button>
        </div>
      </Labelled>
    </div>
  )
}
