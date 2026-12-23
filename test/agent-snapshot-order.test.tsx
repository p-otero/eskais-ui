import { render } from "@testing-library/react"
import { createAgent } from "@ui-sdk/react/agent"
import { expect, test } from "vitest"

import { AgentTaskBoard } from "@/components/ui/agent-task-board"
import { List, ListItem } from "@/components/ui/list-item"
import { Switch } from "@/components/ui/switch"

import { GENERATED_AT, generateTasks } from "./fixtures/agent-tasks"
import { SnapshotTail } from "@/lib/page-step-agent"

// Spec: UI SDK's snapshot (0.1.0-beta.25) lists the first 100 components in page order, then a "more" entry, so a
// component's agent groups come before content that can fill those 100 on its own.
const agent = createAgent()
const pastTheCutoff = () => agent.snapshot().some((entry) => entry.component === SnapshotTail.more)
const snapshotLabels = () => agent.snapshot().map((entry) => entry.label)

test("a long list's row actions come before its rows in a snapshot past 100 entries", () => {
  const ids = Array.from({ length: 120 }, (_, index) => `env-${String(index)}`)
  render(
    <List aria-label="Environments" rowActions={() => [{ id: "stop", label: "Stop", onAction: () => undefined }]}>
      {ids.map((id) => (
        <ListItem key={id} id={id} title={id} trailing={<Switch aria-label={`Watch ${id}`} />} />
      ))}
    </List>,
  )
  expect(pastTheCutoff()).toBe(true)
  const labels = snapshotLabels()
  expect(labels).toContain("Stop")
  expect(labels.indexOf("Stop")).toBeLessThan(labels.indexOf("Watch env-0"))
})

test("a board's move and proposal groups come before its cards in a snapshot past 100 entries", () => {
  render(
    <AgentTaskBoard
      tasks={generateTasks(120, 0)}
      mode="live"
      now={GENERATED_AT}
      onMoveTask={() => undefined}
      onApproveProposal={() => undefined}
      onRejectProposal={() => undefined}
    />,
  )
  expect(pastTheCutoff()).toBe(true)
  const labels = snapshotLabels()
  expect(labels).toContain("Task moves")
  expect(labels).toContain("Proposal decisions")
})
