export const NoticeTone = { success: "success", warning: "warning", error: "error" } as const
export type NoticeTone = (typeof NoticeTone)[keyof typeof NoticeTone]

/** What an action's run tells the person once it ends: a toast's words, with Undo or a retry of the failed rows. */
export type Notice = {
  tone: NoticeTone
  title: string
  description?: string | undefined
  action?: { label: string; onAction: () => void } | undefined
}

/** Shows a notice: the app's toast. */
export type Notify = (notice: Notice) => void
