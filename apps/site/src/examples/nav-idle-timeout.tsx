import { useIdleHold } from "@eskais/app-sdk/auth/react"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { NavIdleTimeout } from "@/components/ui/nav-idle-timeout"
import { Switch } from "@/components/ui/switch"
import { Label } from "@/components/ui/label"

import { Backoffice } from "./app-sdk-backoffice"

function Upload() {
  const [uploading, setUploading] = useState(false)
  useIdleHold("upload", { enabled: uploading })
  return (
    <Label className="pointer-coarse:min-h-(--control-height-touch)">
      <Switch checked={uploading} onCheckedChange={setUploading} />
      Uploading a file (holds the session)
    </Label>
  )
}

function Session() {
  const [run, setRun] = useState(0)
  const [state, setState] = useState("Not started")
  return (
    <div className="flex flex-col items-start gap-items">
      <div className="flex flex-wrap items-center gap-items">
        <Button
          variant="outline"
          onClick={() => {
            setRun((current) => current + 1)
            setState("Signed in: the warning shows after 5 seconds without activity")
          }}
        >
          {run === 0 ? "Sign in" : "Sign in again"}
        </Button>
        <Upload />
      </div>
      <p aria-live="polite" className="text-body-sm text-muted-foreground">
        {state}
      </p>
      {run === 0 ? null : (
        <NavIdleTimeout
          key={run}
          after={15_000}
          warnFor={10_000}
          crossTab={false}
          onIdle={() => {
            setRun(0)
            setState("Signed out")
          }}
        />
      )}
    </div>
  )
}

export default function NavIdleTimeoutDemo() {
  return <Backoffice>{() => <Session />}</Backoffice>
}
