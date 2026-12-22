/** Where a chat's reply stands: sent and waiting, arriving, being stopped, or done and ready for the next message. */
export const ChatStatus = {
  submitted: "submitted",
  streaming: "streaming",
  stopping: "stopping",
  ready: "ready",
} as const
export type ChatStatus = (typeof ChatStatus)[keyof typeof ChatStatus]

/** What a composer was doing when it failed: sending the message or stopping the reply. */
export const ComposerAction = {
  send: "send",
  stop: "stop",
} as const
export type ComposerAction = (typeof ComposerAction)[keyof typeof ComposerAction]

/** Which key sends: Enter (Shift+Enter starts a line), only Cmd/Ctrl+Enter, or `auto`: Enter from a hardware keyboard only. */
export const SubmitShortcut = {
  auto: "auto",
  enter: "enter",
  modEnter: "mod+enter",
} as const
export type SubmitShortcut = (typeof SubmitShortcut)[keyof typeof SubmitShortcut]
