import { useState } from "react"

import { KillSwitch } from "@/components/ui/kill-switch"
import type { KillSwitchState } from "@/components/ui/kill-switch-primitive"

export default function KillSwitchDemo() {
  const [state, setState] = useState<KillSwitchState>("running")
  return (
    <KillSwitch
      className="w-full max-w-sm"
      state={state}
      onStop={() =>
        new Promise<void>((done) => setTimeout(done, 500)).then(() => {
          setState("stopping")
          setTimeout(() => setState("stopped"), 900)
        })
      }
      onResume={() => setState("running")}
      text={{
        title: "Agent",
        status: {
          running: "The agent is running.",
          sending: "Sending the stop order…",
          unsent: "The stop order has NOT arrived. The agent is still running.",
          stopping: "Stopping: the agent is finishing its current step.",
          stopped: "Stopped. Nothing is running.",
          unknown: "Can't tell whether the agent is running.",
        },
        stop: "Stop everything",
        retry: "Send the stop again",
        withdraw: "Don't stop",
        resume: "Resume",
        resumeTitle: "Start the agent again?",
        resumeConfirm: "Start again",
      }}
    />
  )
}
