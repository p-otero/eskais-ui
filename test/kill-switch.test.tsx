import { act, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import { useState } from "react"
import { renderToString } from "react-dom/server"
import { afterEach, expect, test, vi } from "vitest"

import { KillSwitch, type KillSwitchText } from "@/components/ui/kill-switch"
import type { KillSwitchState } from "@/components/ui/kill-switch-primitive"
import { readAnnouncements } from "@/lib/test-utils"

import { axeViolations } from "./axe"

const agent = createAgent({ allow: (step) => !step.confirm })

afterEach(() => {
  vi.restoreAllMocks()
})

const text: KillSwitchText = {
  title: "Agent",
  status: {
    running: "Running",
    sending: "Sending the stop",
    unsent: "Stop not sent: the agent is still running",
    stopping: "Stopping",
    stopped: "Stopped",
    unknown: "Can't tell whether it's running",
  },
  stop: "Stop everything",
  retry: "Send stop again",
  withdraw: "Don't stop",
  resume: "Resume",
  resumeTitle: "Start the agent again?",
  resumeConfirm: "Start again",
  resumeAgentConfirm: "Starts the agent again",
}

const ignore = () => undefined
const status = () => document.querySelector("[data-slot=kill-switch-status]")?.textContent
const stopButton = () => screen.getByRole("button", { name: /Stop everything|Send stop again/ })
const setOnline = (online: boolean) => {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(online)
  act(() => {
    window.dispatchEvent(new Event(online ? "online" : "offline"))
  })
}

function Switch({ onStop, onResume }: { onStop: () => Promise<unknown>; onResume?: () => unknown }) {
  const [state, setState] = useState<KillSwitchState>("running")
  return (
    <>
      <button type="button" onClick={() => setState("stopped")}>
        Server says stopped
      </button>
      <KillSwitch
        state={state}
        onStop={() => onStop().then(() => setState("stopping"))}
        onResume={
          onResume &&
          (() => {
            onResume()
            setState("running")
          })
        }
        text={text}
      />
    </>
  )
}

test("the first press sends the stop, without confirming, and it never says stopped until the app does", async () => {
  const user = userEvent.setup({ delay: null })
  const onStop = vi.fn(() => Promise.resolve())
  const { container } = render(<Switch onStop={onStop} />)
  expect(status()).toBe("Running")
  await user.click(stopButton())
  expect(onStop).toHaveBeenCalledTimes(1)
  await waitFor(() => expect(status()).toBe("Stopping"))
  await user.click(screen.getByRole("button", { name: "Server says stopped" }))
  expect(status()).toBe("Stopped")
  await waitFor(() => expect(readAnnouncements().assertive).toBe("Stopped"))
  expect(await axeViolations(container)).toEqual([])
})

test("a failed stop says plainly it has not arrived, never duplicates, and goes again when the network returns", async () => {
  const user = userEvent.setup({ delay: null })
  let fail: (error: Error) => void = ignore
  const onStop = vi.fn(() => new Promise((_resolve, reject) => (fail = reject)))
  render(<Switch onStop={onStop} />)
  setOnline(false)
  await user.click(stopButton())
  expect(status()).toBe("Stop not sent: the agent is still running")
  await user.click(stopButton())
  expect(onStop).toHaveBeenCalledTimes(1)
  await act(async () => fail(new Error("offline")))
  expect(status()).toBe("Stop not sent: the agent is still running")
  await waitFor(() => expect(readAnnouncements().assertive).toBe("Stop not sent: the agent is still running"))
  expect(screen.getByRole("button", { name: "Send stop again" })).toBeTruthy()

  onStop.mockImplementation(() => Promise.resolve())
  setOnline(true)
  await waitFor(() => expect(onStop).toHaveBeenCalledTimes(2))
  await waitFor(() => expect(status()).toBe("Stopping"))
})

test("an unsent order can be taken back, and nothing retries once it's gone", async () => {
  const user = userEvent.setup({ delay: null })
  const onStop = vi.fn(() => Promise.reject(new Error("down")))
  const { unmount } = render(<Switch onStop={onStop} />)
  await user.click(stopButton())
  await waitFor(() => expect(status()).toBe("Stop not sent: the agent is still running"))
  await user.click(screen.getByRole("button", { name: "Don't stop" }))
  expect(status()).toBe("Running")
  setOnline(true)
  expect(onStop).toHaveBeenCalledTimes(1)
  await user.click(stopButton())
  await waitFor(() => expect(onStop).toHaveBeenCalledTimes(2))
  unmount()
  setOnline(true)
  expect(onStop).toHaveBeenCalledTimes(2)
})

test("an agent can stop; it can't resume", async () => {
  const onStop = vi.fn(() => Promise.resolve())
  const onResume = vi.fn()
  render(<Switch onStop={onStop} onResume={onResume} />)
  const result = await agent.act({ steps: [{ ref: "Agent", action: "stop" }] })
  expect(result.ok, result.error?.message).toBe(true)
  expect(onStop).toHaveBeenCalledTimes(1)
  await waitFor(() => expect(status()).toBe("Stopping"))
  act(() => screen.getByRole("button", { name: "Server says stopped" }).click())
  const labels = agent.snapshot().map((entry) => entry.label)
  expect(labels.some((label) => label?.includes("Resume") || label?.includes("Start the agent again"))).toBe(false)
  const resume = await agent.act({ steps: [{ ref: "Resume", action: "press" }] })
  expect(resume.ok).toBe(false)
  expect(onResume).not.toHaveBeenCalled()
})

test("resume asks a person first", async () => {
  const user = userEvent.setup({ delay: null })
  const onResume = vi.fn()
  render(<Switch onStop={() => Promise.resolve()} onResume={onResume} />)
  await user.click(stopButton())
  await user.click(screen.getByRole("button", { name: "Server says stopped" }))
  await user.click(screen.getByRole("button", { name: "Resume" }))
  expect(onResume).not.toHaveBeenCalled()
  await user.click(await screen.findByRole("button", { name: "Start again" }))
  await waitFor(() => expect(onResume).toHaveBeenCalledTimes(1))
})

test("server render shows the app's state", () => {
  const html = renderToString(<KillSwitch state="unknown" onStop={() => undefined} text={text} />)
  expect(html).toContain("Can&#x27;t tell whether it&#x27;s running")
  expect(html).toContain('data-state="unknown"')
})
