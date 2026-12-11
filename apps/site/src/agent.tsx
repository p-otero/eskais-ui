import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  createConfirm,
} from "@ui-sdk/react/alert-dialog"
import { createAgent } from "@ui-sdk/react/agent"

import { buttonVariants } from "@/components/ui/button"
import { backdropClassName, contentClassName } from "@/components/ui/dialog"

type ApprovalRequest = { sentence: string }

// Spec: the approval is its own top-layer dialog: a modal the agent opened makes the rest of the page inert.
const approval = createConfirm<ApprovalRequest>()

const approvalListeners = new Set<(sentence: string) => void>()

function onApprovalAsked(listener: (sentence: string) => void) {
  approvalListeners.add(listener)
  return () => {
    approvalListeners.delete(listener)
  }
}

const agent = createAgent({
  allow: (step, { signal }) => {
    if (!step.confirm) return true
    for (const listener of approvalListeners) listener(step.confirm)
    signal.addEventListener("abort", () => approval.controller.close(), {
      once: true,
    })
    return approval({ sentence: step.confirm })
  },
})

function AgentApproval() {
  return (
    <AlertDialog controller={approval.controller}>
      <AlertDialogBackdrop className={backdropClassName} />
      <AlertDialogContent<ApprovalRequest> className={contentClassName}>
        {(state) => (
          <>
            <div className="flex flex-col gap-inline">
              <AlertDialogTitle className="text-title">An agent needs your approval</AlertDialogTitle>
              <AlertDialogDescription className="text-body text-muted-foreground">
                What it does: {state.payload?.sentence}
              </AlertDialogDescription>
            </div>
            <div className="flex flex-col-reverse gap-items sm:flex-row sm:justify-end">
              <AlertDialogClose className={buttonVariants({ variant: "outline" })}>Deny</AlertDialogClose>
              <AlertDialogClose value="confirm" className={buttonVariants({ variant: "destructive" })}>
                Approve
              </AlertDialogClose>
            </div>
          </>
        )}
      </AlertDialogContent>
    </AlertDialog>
  )
}

export { agent, AgentApproval, approval, onApprovalAsked }
