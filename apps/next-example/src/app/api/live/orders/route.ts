import { work } from "../../../../admin/work-backend"

// Spec: a server-sent event stream of order changes for `defineLive`; every write through the orders backend sends one.
export const dynamic = "force-dynamic"

export function GET(request: Request) {
  const encoder = new TextEncoder()
  const subscription: { stop?: () => void } = {}
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const write = (text: string) => controller.enqueue(encoder.encode(text))
      const send = (data: string) => write(`data: ${data}\n\n`)
      write(": connected\n\n")
      work.liveListeners.add(send)
      const ping = setInterval(() => write(": ping\n\n"), 15_000)
      const stop = () => {
        work.liveListeners.delete(send)
        clearInterval(ping)
      }
      subscription.stop = stop
      request.signal.addEventListener("abort", () => {
        stop()
        controller.close()
      })
    },
    cancel() {
      subscription.stop?.()
    },
  })
  return new Response(stream, {
    headers: { "content-type": "text/event-stream", "cache-control": "no-cache, no-transform" },
  })
}
