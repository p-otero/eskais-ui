"use client"

import { IdleStatus } from "@eskais/app-sdk/auth"
import { type IdleTimeout, type IdleTimeoutOptions } from "@eskais/app-sdk/auth"
import { sessionLabelsOf } from "@eskais/app-sdk"
import { useLabels } from "@eskais/app-sdk/react"
import { useIdleTimeout } from "@eskais/app-sdk/auth/react"
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@ui-sdk/react/alert-dialog"

import { buttonVariants } from "@/components/ui/button"
import { backdropClassName, contentClassName } from "@/components/ui/dialog"
import { cn } from "@/lib/utils"

const signOutValue = "sign-out"

function clockOf(seconds: number) {
  const minutes = Math.floor(seconds / 60)
  return `${String(minutes)}:${String(seconds % 60).padStart(2, "0")}`
}

type NavIdleTimeoutProps = (
  | IdleTimeoutOptions
  | {
      /** A `createIdleTimeout` of yours, shared with code outside React. */
      timeout: IdleTimeout
    }
) & { className?: string }

/**
 * Signs the person out after `after` ms without activity in any of the app's tabs, warning `warnFor` ms before with a
 * countdown, "Stay signed in" and "Sign out", in the `DataLayer`'s language. `useIdleHold("upload")` (or
 * `sessionHolds.hold`) keeps it from ending meanwhile. `onIdle` signs out, after drafts flush (`onSessionEnd`).
 */
function NavIdleTimeout({ className, ...given }: NavIdleTimeoutProps) {
  const labels = useLabels(sessionLabelsOf)
  const idle = useIdleTimeout("timeout" in given ? given.timeout : given)
  const text = labels
  return (
    <AlertDialog
      open={idle.status === IdleStatus.warning}
      onOpenChange={(open, details) => {
        if (open) return
        if (details.returnValue === signOutValue) void idle.end()
        else idle.stay()
      }}
    >
      <AlertDialogBackdrop className={backdropClassName} />
      <AlertDialogContent
        render={(part) => <div {...part} data-slot="nav-idle-timeout" />}
        className={cn(contentClassName, "max-w-md", className)}
      >
        <div className="flex min-h-0 flex-1 flex-col gap-inline">
          <AlertDialogTitle className="shrink-0 text-title leading-none">{text.idleTitle}</AlertDialogTitle>
          <AlertDialogDescription className="text-body text-muted-foreground">
            {text.idleCountdown(clockOf(idle.secondsLeft))}
          </AlertDialogDescription>
        </div>
        <div className="flex shrink-0 flex-col-reverse gap-items sm:flex-row sm:justify-end">
          <AlertDialogClose
            value={signOutValue}
            data-agent-confirm={text.signOut}
            className={buttonVariants({ variant: "outline" })}
          >
            {text.signOut}
          </AlertDialogClose>
          <AlertDialogClose className={buttonVariants({ variant: "default" })}>{text.staySignedIn}</AlertDialogClose>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  )
}

export { NavIdleTimeout }
export type { NavIdleTimeoutProps }
