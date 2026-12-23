import { useState } from "react"

import { PromptComposer, type PromptCommand, type PromptMention } from "@/components/ui/prompt-composer"
import { toast } from "@/components/ui/toast"

import { Section } from "../section"
import { ChatStatus } from "@/lib/composer"

const teammates: PromptMention[] = [
  { value: "ines", label: "Inès Moreau", description: "Research", kind: "person" },
  { value: "kofi", label: "Kofi Mensah", description: "Infrastructure", kind: "person" },
  { value: "wren", label: "Wren Takahashi", description: "Design", kind: "person" },
  { value: "roadmap", label: "roadmap.md", description: "Edited yesterday", kind: "file" },
  { value: "launch", label: "launch", description: "14 members", kind: "channel" },
]

const commands: PromptCommand[] = [
  { value: "summarize", label: "summarize", description: "Sum up the thread so far" },
  {
    value: "draft",
    label: "draft",
    description: "Draft a reply",
    arguments: [{ name: "tone", required: true, items: ["warm", "brief", "formal"] }],
  },
  { value: "plan", label: "plan", description: "Turn the request into steps" },
]

const models = [
  { value: "swift", label: "Swift" },
  { value: "balanced", label: "Balanced" },
  { value: "deep", label: "Deep reasoning" },
]

function PromptComposerSection() {
  const [status, setStatus] = useState<typeof ChatStatus.ready | typeof ChatStatus.streaming>(ChatStatus.ready)
  return (
    <Section
      title="Prompt composer"
      description="@ mentions and / commands become tokens, files attach by button, drop or paste, a model picker and a microphone slot sit in the toolbar, and Send turns into Stop while a reply streams."
    >
      <PromptComposer
        className="max-w-2xl"
        placeholder="Ask anything. Type @ to mention, / for commands"
        mentions={teammates}
        commands={commands}
        models={models}
        defaultModel="balanced"
        attachments={{ maxFiles: 4, maxSize: 5_000_000 }}
        status={status}
        onSend={(message) => {
          toast.success(`Sent to ${message.model ?? "the default model"}: ${message.text}`)
          setStatus("streaming")
        }}
        onStop={() => {
          setStatus("ready")
        }}
        onVoice={({ insertText }) => {
          insertText("what changed since yesterday?")
        }}
      />
    </Section>
  )
}

export { PromptComposerSection }
