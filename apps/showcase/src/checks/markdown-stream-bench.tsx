import { flushSync } from "react-dom"
import { createRoot } from "react-dom/client"

import { ConversationMarkdown } from "@/components/ui/conversation-markdown"

import { reply } from "../sections/agent-chat/fake-agent"

declare global {
  var streamBench:
    | ((sizeKB: number, tokens: number, withCode?: boolean) => Promise<{ msPerToken: number; blocksKept: boolean }>)
    | undefined
  var referenceBench: ((times: number) => Promise<void>) | undefined
  var benchMark: ((phase: string) => Promise<void>) | undefined
}

const chunk = 12
const settleFrames = 4

const nextTask = () =>
  new Promise<void>((resolve) => {
    const channel = new MessageChannel()
    channel.port1.addEventListener("message", () => resolve(), { once: true })
    channel.port1.start()
    channel.port2.postMessage(0)
  })

const nextFrame = () => new Promise(requestAnimationFrame)

function mount() {
  const host = document.createElement("div")
  host.style.width = "390px"
  document.body.append(host)
  return { host, root: createRoot(host) }
}

// Perf: each token waits for its commit and then a frame, as in a live reply, so a slower or busier machine doesn't
// paint more often per token by fitting fewer tokens in a frame.
async function streamBench(sizeKB: number, tokens: number, withCode = true) {
  const { host, root } = mount()
  let text = ""
  const unit = withCode ? reply : reply.replace(/```ts[\s\S]*?```\n/, "")
  while (text.length < sizeKB * 1024) text += `${unit}\n\n`
  const head = text.slice(0, text.length - tokens * chunk)
  flushSync(() => root.render(<ConversationMarkdown streaming markdown={head} />))
  // Perf: the parts of the blocks already shown bind their observers after the first paint, and those observers
  // report once in the frames after; that is the cost of mounting the reply, not of a token.
  // oxlint-disable-next-line no-await-in-loop -- frames come one after another
  for (let frame = 0; frame < settleFrames; frame += 1) await nextFrame()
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
    // oxlint-disable-next-line no-await-in-loop -- one frame per token
    await nextFrame()
    total += performance.now() - start
  }
  await globalThis.benchMark?.("done")
  observer.disconnect()
  const blocksKept = host.querySelector("h2") === first
  root.unmount()
  host.remove()
  return { msPerToken: total / tokens, blocksKept }
}

const words = reply.split(/\s+/)
const paragraphs = Array.from({ length: 600 }, (_, row) => words.slice(row % 40, (row % 40) + 12))

// Perf: a fixed React and DOM workload that doesn't use the Markdown code, rendered and laid out `times` times, so the
// streaming cost can be read against what the same CPU, under the same load, takes for it.
async function referenceBench(times: number) {
  await globalThis.benchMark?.("reference")
  for (let pass = 0; pass < times; pass += 1) {
    const { host, root } = mount()
    flushSync(() =>
      root.render(
        <div className="text-body">
          {paragraphs.map((line, row) => (
            // oxlint-disable-next-line react/no-array-index-key -- a fixed list that never reorders
            <p key={row} className="my-2">
              {line.map((word, index) =>
                // oxlint-disable-next-line react/no-array-index-key -- a fixed list that never reorders
                index % 3 === 0 ? <strong key={index}>{word} </strong> : <span key={index}>{word} </span>,
              )}
            </p>
          ))}
        </div>,
      ),
    )
    void host.offsetHeight
    root.unmount()
    host.remove()
  }
  await globalThis.benchMark?.("referenced")
}

globalThis.streamBench = streamBench
globalThis.referenceBench = referenceBench

function MarkdownStreamBench() {
  return <main className="p-inset-surface">Markdown stream bench</main>
}

export { MarkdownStreamBench }
