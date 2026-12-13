import { useDialogs } from "@eskais/app-sdk/react"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { NavDialogs } from "@/components/ui/nav-dialogs"

import { Backoffice } from "./app-sdk-backoffice"

function Requests() {
  const dialogs = useDialogs()
  const [answer, setAnswer] = useState("")
  return (
    <div className="flex flex-col items-start gap-items">
      <div className="flex flex-wrap gap-items">
        {/* oxlint-disable-next-line eskais/destructive-needs-confirm -- opens dialogs.confirm, whose confirm button carries data-agent-confirm */}
        <Button
          variant="destructive"
          onClick={async () => {
            const removed = await dialogs.confirm({
              title: "Delete the order?",
              description: "Deletes the order and its lines.",
              confirmLabel: "Delete",
              tone: "destructive",
            })
            setAnswer(removed ? "Deleted" : "Kept")
          }}
        >
          Delete order
        </Button>
        <Button
          variant="outline"
          onClick={async () => {
            const reason = await dialogs.prompt({ title: "Why is it on hold?", label: "Reason", required: true })
            setAnswer(reason === null ? "Not on hold" : `On hold: ${reason}`)
          }}
        >
          Put on hold
        </Button>
        <Button
          variant="outline"
          onClick={async () => {
            await dialogs.alert({ title: "Export started", description: "We'll email the file when it's ready." })
            setAnswer("Acknowledged")
          }}
        >
          Export
        </Button>
      </div>
      <p aria-live="polite" className="text-body-sm text-muted-foreground">
        {answer}
      </p>
    </div>
  )
}

export default function NavDialogsDemo() {
  return (
    <Backoffice>
      {() => (
        <>
          <Requests />
          <NavDialogs />
        </>
      )}
    </Backoffice>
  )
}
