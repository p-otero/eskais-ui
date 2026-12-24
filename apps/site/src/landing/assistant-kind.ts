export const AssistantKind = {
  recorder: "process-recorder",
  guide: "page-guide",
  copilot: "page-copilot",
} as const
export type AssistantKind = (typeof AssistantKind)[keyof typeof AssistantKind]
