import { flushSync } from "react-dom"
import { createRoot } from "react-dom/client"

import { ConversationMarkdown } from "@/components/ui/conversation-markdown"

import { reply } from "../sections/agent-chat/fake-agent"

declare global {
  var streamBench:
    | ((sizeKB: number, tokens: number, withCode?: boolean) => Promise<{ msPerToken: number; blocksKept: boolean }>)
    | undefined
  var benchMark: ((phase: string) => Promise<void>) | undefined
}

const chunk = 12

const nextTask = () =>
  new Promise<void>((resolve) => {
    const channel = new MessageChannel()
    channel.port1.addEventListener("message", () => resolve(), { once: true })
    channel.port1.start()
    channel.port2.postMessage(0)
  })

async function streamBench(sizeKB: number, tokens: number, withCode = true) {
  const host = document.createElement("div")
  host.style.width = "390px"
  document.body.append(host)
  const root = createRoot(host)
  let text = ""
  const unit = withCode ? reply : reply.replace(/```ts[\s\S]*?```\n/, "")
  while (text.length < sizeKB * 1024) text += `${unit}\n\n`
  const head = text.slice(0, text.length - tokens * chunk)
  flushSync(() => root.render(<ConversationMarkdown streaming markdown={head} />))
  await new Promise(requestAnimationFrame)
  const first = host.querySelector("h2")
  let total = 0
  let changed = false
  const observer = new MutationObserver(() => {
    changed = true
  })
  observer.observe(host, { subtree: true, childList: true, characterData: true })
  await globalThis.benchMark?.("tokens")
  for (let step = 1; step <= tokens; step += 1) {
    const shown = text.slice(0, head.length + step * chunk)
    changed = false
    const start = performance.now()
    flushSync(() => root.render(<ConversationMarkdown streaming markdown={shown} />))
    // oxlint-disable-next-line no-await-in-loop, no-unmodified-loop-condition -- each wait is one task; the observer sets `changed` once React commits
    for (let wait = 0; wait < 50 && !changed; wait += 1) await nextTask()
    total += performance.now() - start
  }
  await globalThis.benchMark?.("done")
  observer.disconnect()
  const blocksKept = host.querySelector("h2") === first
  root.unmount()
  host.remove()
  return { msPerToken: total / tokens, blocksKept }
}

globalThis.streamBench = streamBench

function MarkdownStreamBench() {
  return <main className="p-inset-surface">Markdown stream bench</main>
}

export { MarkdownStreamBench }
