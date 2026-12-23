import { defineLabels, type LabelsOf } from "./define-labels.ts"
import { consentEn, flowEn } from "./catalog-en-features.ts"
import type { ConsentLabels, FlowLabels } from "../core/flow-labels.ts"
import type { MessageValues } from "./format.ts"

/** `FlowLabels` in a locale; `useLabels(flowLabelsOf)` reads it in the layer's. */
export const flowLabelsOf: LabelsOf<FlowLabels> = /* @__PURE__ */ defineLabels({ flow: flowEn }, ({ t }) => {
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
})

/** `ConsentLabels` in a locale; `useLabels(consentLabelsOf)` reads it in the layer's. */
export const consentLabelsOf: LabelsOf<ConsentLabels> = /* @__PURE__ */ defineLabels(
  { consent: consentEn },
  ({ t }) => ({
    accept: (document) => t("consent.accept", { document }),
    required: (document) => t("consent.required", { document }),
    version: (version) => t("consent.version", { version }),
  }),
)
