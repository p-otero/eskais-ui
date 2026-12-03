import { useRef, useState } from "react"

import { Button } from "@/components/ui/button"
import { ConversationMarkdown } from "@/components/ui/conversation-markdown"

const reply = [
  "## Summary",
  "",
  "The retry now lives **inside** the upload step, so a dropped connection resumes.",
  "",
  "- Offsets are kept",
  "- A second failure stops",
  "",
  "```ts",
  "await upload(file, response.offset)",
  "```",
  "",
  "Notes are in [the upload guide](https://docs.example.com/uploads). This link names one site and goes to another: [docs.example.com](https://docs.examp1e.net).",
  "",
  "![A diagram of the retry](https://images.example.com/retry.png)",
].join("\n")

export default function ConversationMarkdownDemo() {
  const [shown, setShown] = useState(reply)
  const [streaming, setStreaming] = useState(false)
  const timer = useRef<ReturnType<typeof setInterval> | undefined>(undefined)
  const stream = () => {
    clearInterval(timer.current)
    let length = 0
    setStreaming(true)
    timer.current = setInterval(() => {
      length = Math.min(reply.length, length + 6)
      setShown(reply.slice(0, length))
      if (length === reply.length) {
        clearInterval(timer.current)
        setStreaming(false)
      }
    }, 40)
  }
  return (
    <div className="flex w-full max-w-md flex-col gap-group">
      <div className="min-h-96 rounded-surface border bg-card p-inset-surface">
        <ConversationMarkdown markdown={shown} streaming={streaming} />
      </div>
      <Button variant="outline" className="self-start" onClick={stream}>
        Stream it again
      </Button>
    </div>
  )
}
