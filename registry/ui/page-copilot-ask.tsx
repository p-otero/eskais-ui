"use client"

import { Button as PlainButton } from "@ui-sdk/react/button"
import { PencilLineIcon } from "lucide-react"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { PageAssistantPanel } from "@/components/ui/page-assistant"
import { usePageCopilotLabels } from "@/components/ui/page-copilot-labels"
import { Textarea } from "@/components/ui/textarea"
import { CopilotPhase, type CopilotSession, type CopilotState } from "@/lib/copilot-session"

/** The copilot's own badge: a pencil, since it only writes in the margin until it's told to go ahead. */
function PageCopilotBadge() {
  return (
    <span
      aria-hidden
      data-slot="page-copilot-badge"
      className="inline-flex size-control-sm shrink-0 items-center justify-center rounded-full border border-info-border bg-info-soft text-info-soft-foreground"
    >
      <PencilLineIcon className="size-4" />
    </span>
  )
}

type CopilotAskProps = {
  session: CopilotSession
  onAsk: (request: string) => unknown
  state: CopilotState
  examples: readonly string[]
  onClose: (() => void) | undefined
}

function replyWords({ reply }: CopilotState, labels: ReturnType<typeof usePageCopilotLabels>) {
  if (reply === null) return ""
  return "failed" in reply ? labels.failed(reply.failed) : (reply.unsure ?? labels.nothing)
}

/** Where a person says what they want done on the screen. */
function CopilotAsk({ session, onAsk, state, examples, onClose }: CopilotAskProps) {
  const labels = usePageCopilotLabels()
  const [request, setRequest] = useState(state.request)
  const isProposing = state.phase === CopilotPhase.proposing
  const reply = replyWords(state, labels)
  const ask = (words: string) => {
    if (words.trim() !== "") onAsk(words)
  }
  return (
    <PageAssistantPanel
      label={labels.copilot}
      mark={<PageCopilotBadge />}
      title={labels.copilot}
      description={labels.about}
      folded={reply === "" && !isProposing}
      onClose={onClose}
    >
      <div className="flex flex-col gap-group">
        <form
          className="flex flex-col gap-items"
          onSubmit={(event) => {
            event.preventDefault()
            ask(request)
          }}
        >
          <Textarea
            aria-label={labels.request}
            placeholder={labels.request}
            rows={2}
            value={request}
            readOnly={isProposing}
            onValueChange={setRequest}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return
              event.preventDefault()
              ask(request)
            }}
          />
          <output className="text-body-sm text-warning-soft-foreground empty:hidden">{reply}</output>
          <div className="flex justify-end gap-items">
            {isProposing ? (
              <Button
                variant="ghost"
                onClick={() => {
                  session.cancel()
                }}
              >
                {labels.cancel}
              </Button>
            ) : null}
            <Button type="submit" loading={isProposing}>
              {labels.propose}
            </Button>
          </div>
        </form>
        {examples.length === 0 ? null : (
          <section aria-label={labels.examples} className="flex flex-col gap-inline">
            <h3 className="text-meta tracking-meta text-muted-foreground uppercase">{labels.examples}</h3>
            <ul className="flex flex-col divide-y">
              {examples.map((example) => (
                <li key={example}>
                  <PlainButton
                    disabled={isProposing}
                    className="block w-full rounded-sm py-inline text-start text-body-sm transition-colors duration-micro outline-none hover:text-link focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 pointer-coarse:min-h-(--control-height-touch)"
                    onClick={() => {
                      setRequest(example)
                      ask(example)
                    }}
                  >
                    {example}
                  </PlainButton>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </PageAssistantPanel>
  )
}

export { CopilotAsk, PageCopilotBadge }
