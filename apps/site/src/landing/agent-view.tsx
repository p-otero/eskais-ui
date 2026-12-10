import { useState } from "react"

import { Button } from "@/components/ui/button"
import { SectionHeading } from "@/components/ui/section-heading"
import { TaskCard } from "@/components/ui/task-card"
import { agentTaskBoardLabels } from "@/lib/agent-task-board-labels"
import type { TaskView } from "@/lib/agent-task-types"

import { GENERATED_AT, sampleStages, sampleTasks } from "../examples/fixtures"

const proposal = sampleTasks.find((task) => task.id === "T-011") ?? sampleTasks[0]!
const labels = agentTaskBoardLabels.proposals
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

type Line = { term: string; value: string }
type Layer = { name: string; source: string; lines: Line[] }

function layersFor(task: TaskView): Layer[] {
  const open = task.status === "proposed"
  return [
    {
      name: "Read",
      source: "UI SDK bridge",
      lines: open
        ? [
            { term: "button", value: `"${labels.approveName(task.id)}"` },
            { term: "button", value: `"${labels.rejectName(task.id)}"` },
          ]
        : [
            { term: "status", value: task.status },
            { term: "button", value: "none left: the proposal is decided" },
          ],
    },
    {
      name: "Act",
      source: "Eskais primitive",
      lines: [{ term: "agent-task-proposals", value: "approveProposal(id), rejectProposal(id)" }],
    },
    {
      name: "Confirm",
      source: "data-agent-confirm",
      lines: [
        { term: "approve", value: labels.approveAgentConfirm(task.id) },
        { term: "then", value: "the step waits for a person to approve it" },
      ],
    },
    {
      name: "Refuse",
      source: "@/lib/action-refusal",
      lines: [
        { term: "voice-input.start", value: "start isn't available while listening." },
        { term: "approveProposal", value: "approveProposal was refused by the app." },
      ],
    },
  ]
}

function LiveCard({ task, onDecide }: { task: TaskView; onDecide: (status: TaskView["status"]) => void }) {
  return (
    <div className="relative isolate flex flex-col justify-center gap-group px-section py-section">
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-grid-lines" />
      <div className="flex items-center justify-between font-mono text-caption tracking-meta text-muted-foreground uppercase">
        <span>TaskCard · live</span>
        <span>{task.status === "proposed" ? "waits for a person" : `moved to ${task.status}`}</span>
      </div>
      <div className="border border-dashed border-input-strong p-inline">
        <TaskCard
          task={task}
          mode="live"
          now={GENERATED_AT}
          locale="en-US"
          timeZone="UTC"
          stages={sampleStages}
          onApproveProposal={async () => {
            await wait(600)
            onDecide("todo")
          }}
          onRejectProposal={async () => {
            await wait(400)
            onDecide("cancelled")
          }}
        />
      </div>
    </div>
  )
}

function AgentView() {
  const [task, setTask] = useState<TaskView>(proposal)
  const decide = (status: TaskView["status"]) =>
    setTask((current) => ({ ...current, status, decisionNeeded: undefined }))
  return (
    <section aria-labelledby="agent-view-title" className="flex flex-col gap-section py-section">
      <SectionHeading
        headingId="agent-view-title"
        eyebrow="What an agent sees"
        title="UI SDK names every control. Eskais says what an agent may do with it."
        description="UI SDK's bridge gives an agent each control's role and name. On top of it, Eskais primitives declare their own agent actions, refuse with a reason when an action can't run, and hold destructive presses for a person."
      />
      <div className="grid grid-cols-2 border max-lg:grid-cols-1">
        <LiveCard task={task} onDecide={decide} />
        <div className="flex flex-col border-s max-lg:border-s-0 max-lg:border-t">
          <dl className="flex flex-col">
            {layersFor(task).map((layer) => (
              <div
                key={layer.name}
                className="grid grid-cols-4 gap-group border-b px-section py-group last:border-b-0 max-sm:grid-cols-1 max-sm:gap-items"
              >
                <dt className="flex flex-col gap-inline">
                  <span className="text-title-sm">{layer.name}</span>
                  <span className="font-mono text-caption text-muted-foreground">{layer.source}</span>
                </dt>
                <dd className="col-span-3 flex min-w-0 flex-col gap-inline font-mono text-body-sm max-sm:col-span-1">
                  {layer.lines.map((line) => (
                    <span key={line.term + line.value} className="break-words">
                      <span className="text-muted-foreground">{line.term}</span> {line.value}
                    </span>
                  ))}
                </dd>
              </div>
            ))}
          </dl>
          {task.status !== "proposed" && (
            <div className="flex flex-wrap items-center justify-between gap-items border-t px-section py-group">
              <p className="text-body-sm text-muted-foreground">A person pressed it, so nothing waited.</p>
              <Button variant="outline" size="sm" onClick={() => setTask(proposal)}>
                Reset the demo
              </Button>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}

export { AgentView }
