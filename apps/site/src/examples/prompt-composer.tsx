import { useState } from "react"

import { PromptComposer, type PromptCommand, type PromptMention } from "@/components/ui/prompt-composer"

const mentions: PromptMention[] = [
  { value: "amara", label: "Amara Osei", description: "Support lead", kind: "person" },
  { value: "jonas", label: "Jonas Lind", description: "Billing", kind: "person" },
  { value: "refunds", label: "refund-policy.md", description: "Help centre", kind: "file" },
]

const commands: PromptCommand[] = [
  { value: "summarize", label: "summarize", description: "Sum up the ticket" },
  {
    value: "refund",
    label: "refund",
    description: "Draft a refund note",
    arguments: [{ name: "amount", required: true }],
  },
]

export default function PromptComposerDemo() {
  const [sent, setSent] = useState("")
  return (
    <div className="flex w-full max-w-xl flex-col gap-items">
      <PromptComposer
        placeholder="Type @ to mention, / for commands"
        mentions={mentions}
        commands={commands}
        attachments
        models={[
          { value: "quick", label: "Quick" },
          { value: "thorough", label: "Thorough" },
        ]}
        defaultModel="quick"
        onSend={(message) => {
          setSent(message.text)
        }}
      />
      <p className="text-body-sm text-muted-foreground" aria-live="polite">
        {sent ? `Sent: ${sent}` : "Nothing sent yet."}
      </p>
    </div>
  )
}
