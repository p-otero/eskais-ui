import { useState } from "react"

import { MobileActionBar } from "@/components/ui/action-bar"
import { Button } from "@/components/ui/button"

export default function ActionBarDemo() {
  const [saved, setSaved] = useState(false)

  return (
    <div className="flex w-full max-w-sm flex-col gap-group">
      <p className="text-body-sm text-muted-foreground">
        On a narrow screen this bar sits at the bottom of the window; on a wide one it stays here.
      </p>
      <MobileActionBar label="Draft actions">
        <div className="flex gap-items">
          <Button
            variant="outline"
            className="flex-1"
            data-agent-confirm="Discards the draft"
            onClick={() => setSaved(false)}
          >
            Discard
          </Button>
          <Button className="flex-1" onClick={() => setSaved(true)}>
            {saved ? "Saved" : "Save draft"}
          </Button>
        </div>
      </MobileActionBar>
    </div>
  )
}
