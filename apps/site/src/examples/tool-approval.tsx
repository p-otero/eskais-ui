import { useState } from "react"

import { Button } from "@/components/ui/button"
import { ToolApproval, type ToolApprovalRequest, type ToolApprovalState } from "@/components/ui/tool-approval"

const first: ToolApprovalRequest = {
  id: "call-12",
  revision: "sha256:2be1",
  tool: { name: "files.delete", title: "Delete the build cache" },
  risk: { tone: "destructive", label: "Can't be undone", description: "The folder and everything in it is removed." },
  argumentsJson: '{\n  "path": "/workspace/.cache/build",\n  "recursive": true\n}',
  rows: [
    { label: "Folder", value: "/workspace/.cache/build" },
    { label: "Include subfolders", value: "Yes" },
  ],
}

const changed: ToolApprovalRequest = {
  ...first,
  revision: "sha256:7c04",
  argumentsJson: '{\n  "path": "/workspace",\n  "recursive": true\n}',
  rows: [
    { label: "Folder", value: "/workspace" },
    { label: "Include subfolders", value: "Yes" },
  ],
}

export default function ToolApprovalDemo() {
  const [request, setRequest] = useState(first)
  const [state, setState] = useState<ToolApprovalState>("pending")
  const decide = (next: ToolApprovalState) =>
    new Promise<void>((done) => setTimeout(done, 500)).then(() => setState(next))
  return (
    <div className="flex w-full max-w-md flex-col gap-group rounded-surface border bg-card p-inset-surface">
      <ToolApproval
        request={request}
        state={state}
        onApprove={() => decide("approved")}
        onReject={() => decide("rejected")}
        text={{
          approve: "Delete",
          reject: "Keep it",
          arguments: "Exact arguments, as signed",
          summary: "Summary (the arguments below are what is signed)",
          changed: "The agent changed this request. Review it again before deciding.",
          reviewAgain: "Review again",
          approved: "Approved: the folder is being deleted.",
          rejected: "Rejected: nothing was deleted.",
          expired: "This request expired.",
          superseded: "A newer request replaced this one.",
          error: "The decision didn't reach the agent. Try again.",
        }}
      />
      <Button
        variant="outline"
        size="sm"
        className="self-start"
        onClick={() => {
          setState("pending")
          setRequest((current) => (current === first ? changed : first))
        }}
      >
        Let the agent change the request
      </Button>
    </div>
  )
}
