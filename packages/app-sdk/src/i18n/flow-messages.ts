import type { ConsentLabels, FlowLabels } from "../core/flow-labels.ts"
import type { LinesLabels } from "../core/lines-labels.ts"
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

export function linesLabelsOf(t: Translate): LinesLabels {
  const l = (key: string, values?: MessageValues) => t(`lines.${key}`, values)
  return {
    line: (line) => l("line", { line }),
    add: l("add"),
    remove: (line) => l("remove", { line }),
    moveUp: (line) => l("moveUp", { line }),
    moveDown: (line) => l("moveDown", { line }),
    total: l("total"),
    empty: l("empty"),
    moved: (line, to) => l("moved", { line, to }),
    readOnly: l("readOnly"),
    noLine: (line) => l("noLine", { line }),
    first: (line) => l("first", { line }),
    last: (line) => l("last", { line }),
  }
}
