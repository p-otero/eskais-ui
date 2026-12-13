import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  createConfirm,
} from "@ui-sdk/react/alert-dialog"
import { createAgent, type AgentAction } from "@ui-sdk/react/agent"

import { buttonVariants } from "@/components/ui/button"
import { backdropClassName, contentClassName } from "@/components/ui/dialog"

type ApprovalWords = { lang: string; title: string; does: (sentence: string) => string; deny: string; approve: string }

/** What the person is asked to approve, and the dialog's own words when the sentence isn't in the site's English. */
type ApprovalRequest = { sentence: string; words?: ApprovalWords }

const english: ApprovalWords = {
  lang: "en",
  title: "An agent needs your approval",
  does: (sentence) => `What it does: ${sentence}`,
  deny: "Deny",
  approve: "Approve",
}

// Spec: the approval is its own top-layer dialog: a modal the agent opened makes the rest of the page inert.
const approval = createConfirm<ApprovalRequest>()

const approvalListeners = new Set<(sentence: string) => void>()

function onApprovalAsked(listener: (sentence: string) => void) {
  approvalListeners.add(listener)
  return () => {
    approvalListeners.delete(listener)
  }
}

type PersonCheck = (step: AgentAction) => ApprovalRequest | undefined

const personChecks = new Set<PersonCheck>()

/** Asks the person before every agent step `check` describes, through the same approval as `data-agent-confirm`. */
function askPersonFor(check: PersonCheck) {
  personChecks.add(check)
  return () => {
    personChecks.delete(check)
  }
}

function requestFor(step: AgentAction): ApprovalRequest | undefined {
  if (step.confirm) return { sentence: step.confirm }
  for (const check of personChecks) {
    const request = check(step)
    if (request) return request
  }
  return undefined
}

const agent = createAgent({
  allow: (step, { signal }) => {
    const request = requestFor(step)
    if (!request) return true
    for (const listener of approvalListeners) listener(request.sentence)
    signal.addEventListener("abort", () => approval.controller.close(), {
      once: true,
    })
    return approval(request)
  },
})

function AgentApproval() {
  return (
    <AlertDialog controller={approval.controller}>
      <AlertDialogBackdrop className={backdropClassName} />
      <AlertDialogContent<ApprovalRequest> className={contentClassName}>
        {({ payload }) => {
          const words = payload?.words ?? english
          return (
            <div lang={words.lang} className="contents">
              <div className="flex flex-col gap-inline">
                <AlertDialogTitle className="text-title">{words.title}</AlertDialogTitle>
                <AlertDialogDescription className="text-body text-muted-foreground">
                  {payload && words.does(payload.sentence)}
                </AlertDialogDescription>
              </div>
              <div className="flex flex-col-reverse gap-items sm:flex-row sm:justify-end">
                <AlertDialogClose className={buttonVariants({ variant: "outline" })}>{words.deny}</AlertDialogClose>
                <AlertDialogClose value="confirm" className={buttonVariants({ variant: "destructive" })}>
                  {words.approve}
                </AlertDialogClose>
              </div>
            </div>
          )
        }}
      </AlertDialogContent>
    </AlertDialog>
  )
}

export { agent, AgentApproval, approval, askPersonFor, onApprovalAsked }
export type { ApprovalRequest, ApprovalWords }
