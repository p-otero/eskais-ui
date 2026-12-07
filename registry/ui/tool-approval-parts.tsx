"use client"

import { usePart, usePrimitive } from "@ui-sdk/react/primitive"
import { useState, type ReactNode } from "react"
import { CheckIcon, CopyIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { ScrollArea, ScrollAreaScrollbar, ScrollAreaViewport } from "@/components/ui/scroll-area"
import { toolApprovalDecision } from "@/components/ui/tool-approval-primitive"
import { VisibleText } from "@/components/ui/visible-text"

type ToolApprovalRow = { label: string; value: string }

const ignoreRefusal = () => undefined

const decisionAttributes = (agentConfirm: string): Record<`data-${string}`, string> => ({
  "data-slot": "tool-approval-decision",
  "data-agent-confirm": agentConfirm,
})

/** The exact text that is signed, whole, scrolled inside a box, with every hidden character drawn. */
function ExactArguments({
  text,
  heading,
  headingId,
  as: Heading,
  copyLabel,
  copiedLabel,
}: {
  text: string
  heading: ReactNode
  headingId: string
  as: "h3" | "h4"
  copyLabel: string
  copiedLabel: string
}) {
  const [copied, setCopied] = useState(false)
  return (
    <section aria-labelledby={headingId} className="flex min-w-0 flex-col gap-inline">
      <div className="flex min-h-control-sm items-center justify-between gap-items">
        <Heading id={headingId} className="text-body-sm font-medium">
          {heading}
        </Heading>
        <Button
          variant="ghost"
          size="sm"
          render={(part) => <button {...part} data-slot="tool-approval-copy" />}
          onClick={() =>
            navigator.clipboard.writeText(text).then(
              () => {
                setCopied(true)
                setTimeout(() => {
                  setCopied(false)
                }, 2000)
              },
              () => {
                setCopied(false)
              },
            )
          }
        >
          {copied ? <CheckIcon /> : <CopyIcon />}
          {copied ? copiedLabel : copyLabel}
        </Button>
      </div>
      <ScrollArea className="flex max-h-64 min-h-0 flex-col rounded-control border bg-muted">
        <ScrollAreaViewport
          id={`${headingId}-text`}
          tabIndex={0}
          aria-labelledby={headingId}
          render={(part) => <pre {...part} data-slot="tool-approval-arguments" />}
          className="m-0 h-auto min-h-0 flex-1 px-inset-item py-inset-item font-mono text-caption whitespace-break-spaces wrap-anywhere"
        >
          <VisibleText text={text} />
        </ScrollAreaViewport>
        <ScrollAreaScrollbar data-agent-hidden="" />
      </ScrollArea>
    </section>
  )
}

/** The rows a person reads first: a summary of the arguments, said to be one. */
function SummaryRows({
  rows,
  heading,
  headingId,
  as: Heading,
}: {
  rows: readonly ToolApprovalRow[]
  heading: ReactNode
  headingId: string
  as: "h3" | "h4"
}) {
  return (
    <section aria-labelledby={headingId} className="flex min-w-0 flex-col gap-inline">
      <Heading id={headingId} className="text-body-sm font-medium">
        {heading}
      </Heading>
      <dl data-slot="tool-approval-rows" className="flex flex-col gap-inline text-body-sm">
        {rows.map((row, index) => (
          // oxlint-disable-next-line react/no-array-index-key -- rows come from the request in order and may repeat a label
          <div key={index} className="flex min-w-0 flex-wrap gap-x-group">
            <dt className="max-w-full shrink-0 text-muted-foreground wrap-anywhere">
              <VisibleText text={row.label} />
            </dt>
            <dd className="min-w-0 flex-1 whitespace-break-spaces wrap-anywhere">
              <VisibleText text={row.value} />
            </dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

/** Lets an agent ask its person for one decision, with `agentApproval="confirm"`. */
function AgentDecision({
  decide,
  agentConfirm,
  label,
  children,
}: {
  decide: (event?: Event) => unknown
  agentConfirm: string
  label: string
  children: ReactNode
}) {
  const handle = usePrimitive(toolApprovalDecision, {
    decide: (event?: Event) => {
      const result = decide(event)
      if (result instanceof Promise) result.then(undefined, ignoreRefusal)
      return result
    },
  })
  return usePart(
    handle,
    "root",
    {},
    {
      ...decisionAttributes(agentConfirm),
      "aria-label": label,
      className: "contents",
      children,
    },
    "span",
  )
}

export { AgentDecision, ExactArguments, SummaryRows }
export type { ToolApprovalRow }
