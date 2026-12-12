import { announce } from "@ui-sdk/core"
import { BotIcon, CheckIcon } from "lucide-react"
import { useState } from "react"

import { Button } from "@/components/ui/button"

import { single } from "../once"

// Perf: the brief needs the item notes and the API, which only component pages load, so it arrives on demand.
const loadBrief = single(() => import("./agent-brief"))

const copiedFor = 2000

async function writeText(text: Promise<string>) {
  // Spec: Safari copies only within the press, so a brief still loading goes in as a promised ClipboardItem.
  if (typeof ClipboardItem === "function" && typeof navigator.clipboard.write === "function") {
    const blob = text.then((value) => new Blob([value], { type: "text/plain" }))
    await navigator.clipboard.write([new ClipboardItem({ "text/plain": blob })])
    return
  }
  await navigator.clipboard.writeText(await text)
}

/** Copies a ready-to-paste brief of the page for a coding agent: how to add it, its props, its actions, its `.md`. */
function CopyForAgent({ route }: { route: string }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await writeText(loadBrief().then(({ agentBrief }) => agentBrief(route)))
    } catch {
      announce("Couldn't copy. Open the page's Markdown instead.", { priority: "assertive" })
      return
    }
    announce("Copied for your agent: the install command, props, agent actions and the Markdown link.")
    setCopied(true)
    setTimeout(() => setCopied(false), copiedFor)
  }
  return (
    <Button
      variant="outline"
      size="sm"
      data-slot="copy-for-agent"
      className="shrink-0"
      onPointerEnter={() => void loadBrief()}
      onFocus={() => void loadBrief()}
      onClick={copy}
    >
      {copied ? <CheckIcon /> : <BotIcon />}
      {copied ? "Copied" : "Copy for agent"}
    </Button>
  )
}

export { CopyForAgent }
