import { defineLabels, type LabelsOf } from "./define-labels.ts"
import { assigneeEn, workflowEn } from "./catalog-en-features.ts"
import type { AssigneeLabels, WorkflowLabels } from "../core/workflow-labels.ts"
import type { MessageValues } from "./format.ts"

/** `WorkflowLabels` in a locale; `useLabels(workflowLabelsOf)` reads it in the layer's. */
export const workflowLabelsOf: LabelsOf<WorkflowLabels> = /* @__PURE__ */ defineLabels(
  { workflow: workflowEn },
  ({ t }) => {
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
  },
)

/** `AssigneeLabels` in a locale; `useLabels(assigneeLabelsOf)` reads it in the layer's. */
export const assigneeLabelsOf: LabelsOf<AssigneeLabels> = /* @__PURE__ */ defineLabels(
  { assignee: assigneeEn },
  ({ t }) => {
    const a = (key: string) => t(`assignee.${key}`)
    return {
      me: a("me"),
      unassigned: a("unassigned"),
      assignToMe: a("assignToMe"),
      assigned: a("assigned"),
      alreadyYours: a("alreadyYours"),
      signedOut: a("signedOut"),
    }
  },
)
