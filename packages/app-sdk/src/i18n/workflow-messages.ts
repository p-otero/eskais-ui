import type { AssigneeLabels, WorkflowLabels } from "../core/workflow-labels.ts"
import type { MessageValues } from "./format.ts"

type Translate = (key: string, values?: MessageValues) => string

export function workflowLabelsOf(t: Translate): WorkflowLabels {
  const w = (key: string, values?: MessageValues) => t(`workflow.${key}`, values)
  return {
    to: (state) => w("to", { state }),
    change: w("change"),
    notFrom: (transition, from, state) => w("notFrom", { transition, from, state }),
    same: (state) => w("same", { state }),
    final: (state) => w("final", { state }),
    noPath: (state, to) => w("noPath", { state, to }),
    unknown: (state) => w("unknown", { state }),
  }
}

export function assigneeLabelsOf(t: Translate): AssigneeLabels {
  const a = (key: string) => t(`assignee.${key}`)
  return {
    me: a("me"),
    unassigned: a("unassigned"),
    assignToMe: a("assignToMe"),
    assigned: a("assigned"),
    alreadyYours: a("alreadyYours"),
    signedOut: a("signedOut"),
  }
}
