"use client"

import { useRef, type ReactNode } from "react"
import { CheckIcon, WifiOffIcon } from "lucide-react"

import { Spinner } from "@/components/ui/spinner"
import { useAnnounceChange } from "@/components/ui/use-announce-change"
import { cn } from "@/lib/utils"

export const ConversationConnectionState = {
  reconnecting: "reconnecting",
  reconnected: "reconnected",
  offline: "offline",
} as const
export type ConversationConnectionState = (typeof ConversationConnectionState)[keyof typeof ConversationConnectionState]

export const ConversationSeparatorKind = { date: "date", connection: "connection" } as const
export type ConversationSeparatorKind = (typeof ConversationSeparatorKind)[keyof typeof ConversationSeparatorKind]

type ConversationSeparatorProps =
  | {
      kind: typeof ConversationSeparatorKind.date
      state?: undefined
      /** The day, like "Yesterday" or a formatted date. */
      children: ReactNode
      action?: undefined
      className?: string
    }
  | {
      kind: typeof ConversationSeparatorKind.connection
      state: ConversationConnectionState
      /** What happened, like "Reconnecting…": read once each time `state` changes. */
      children: ReactNode
      /** A control at the end, like a Button that tries again now. */
      action?: ReactNode
      className?: string
    }

const connectionLook = {
  reconnecting: { icon: <Spinner size="sm" />, className: "text-muted-foreground" },
  reconnected: { icon: <CheckIcon />, className: "text-success-soft-foreground" },
  offline: { icon: <WifiOffIcon />, className: "text-warning-soft-foreground" },
} satisfies Record<ConversationConnectionState, { icon: ReactNode; className: string }>

const line = <span aria-hidden="true" className="h-px min-w-group flex-1 bg-border" />

/**
 * A line across the thread with a day, or with the connection's state, in the reading order between the messages
 * around it. A connection change is announced once, as it happens; a date is read where it stands.
 */
function ConversationSeparator({ kind, state, children, action, className }: ConversationSeparatorProps) {
  const text = useRef<HTMLSpanElement>(null)
  useAnnounceChange(kind === ConversationSeparatorKind.connection ? state : "", () => text.current?.textContent, {
    onMount: kind === ConversationSeparatorKind.connection && state !== ConversationConnectionState.reconnected,
  })
  const look = state === undefined ? undefined : connectionLook[state]
  return (
    <div
      data-slot="conversation-separator"
      data-kind={kind}
      data-state={state}
      aria-live={kind === ConversationSeparatorKind.connection ? "off" : undefined}
      className={cn("flex shrink-0 items-center gap-items text-caption text-muted-foreground", className)}
    >
      {line}
      <span
        className={cn(
          "flex min-w-0 items-center gap-inline font-medium [&_svg]:size-3.5 [&_svg]:shrink-0",
          look?.className,
        )}
      >
        {look === undefined ? null : <span aria-hidden="true">{look.icon}</span>}
        <span ref={text}>{children}</span>
      </span>
      {action === undefined ? null : <span className="flex shrink-0 items-center">{action}</span>}
      {line}
    </div>
  )
}

export { ConversationSeparator }
export type { ConversationSeparatorProps }
