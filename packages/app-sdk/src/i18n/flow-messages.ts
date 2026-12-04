import type { ConsentLabels, FlowLabels } from "../core/flow-labels.ts"
import type { MessageValues } from "./format.ts"

type Translate = (key: string, values?: MessageValues) => string

export function flowLabelsOf(t: Translate): FlowLabels {
  const f = (key: string, values?: MessageValues) => t(`flow.${key}`, values)
  return {
    progress: (step, total) => f("progress", { step, total }),
    finish: f("finish"),
    restart: f("restart"),
    resumed: (date) => f("resumed", { date }),
    firstStep: f("firstStep"),
    lastStep: f("lastStep"),
    busy: f("busy"),
    unknownStep: (step) => f("unknownStep", { step }),
    skippedStep: (step) => f("skippedStep", { step }),
    refused: f("refused"),
    completed: f("completed"),
  }
}

export function consentLabelsOf(t: Translate): ConsentLabels {
  return {
    accept: (document) => t("consent.accept", { document }),
    required: (document) => t("consent.required", { document }),
    version: (version) => t("consent.version", { version }),
  }
}
