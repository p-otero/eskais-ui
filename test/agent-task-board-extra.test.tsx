import { render, screen } from "@testing-library/react"
import { describe, expect, expectTypeOf, test } from "vitest"

import { AgentTaskBoard } from "@/components/ui/agent-task-board"
import { Button } from "@/components/ui/button"
import type { TaskExtra, TaskView } from "@/lib/agent-task-types"

import { GENERATED_AT, sampleTasks } from "./fixtures/agent-tasks"

declare module "@/lib/agent-task-types" {
  interface TaskExtra {
    awaitingApproval?: { gate: string }
  }
}

const tasks: TaskView[] = sampleTasks.map((task, index) =>
  index === 0 ? { ...task, extra: { awaitingApproval: { gate: "merge" } } } : task,
)

describe("TaskView extra", () => {
  test("carries the app's own typed fields to the callbacks that get the task", () => {
    expectTypeOf<TaskExtra["awaitingApproval"]>().toEqualTypeOf<{ gate: string } | undefined>()
    render(
      <AgentTaskBoard
        tasks={tasks}
        mode="snapshot"
        generatedAt={GENERATED_AT}
        timeZone="UTC"
        locale="en-US"
        renderCardActions={(task) =>
          task.extra?.awaitingApproval ? (
            <Button variant="outline" size="sm">{`Open ${task.extra.awaitingApproval.gate} gate of ${task.id}`}</Button>
          ) : null
        }
      />,
    )
    const first = sampleTasks[0]!
    expect(screen.getByRole("button", { name: `Open merge gate of ${first.id}` })).toBeTruthy()
    expect(screen.queryAllByRole("button", { name: /^Open merge gate/ })).toHaveLength(1)
  })
})
