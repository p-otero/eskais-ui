"use client"

import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react"

import type { TerminalController, TerminalSize } from "@/components/ui/terminal-controller"
import type { TerminalEngineEvents, TerminalEngineSettings } from "@/components/ui/terminal-engine"
import { terminalStatuses, type TerminalStatus } from "@/components/ui/terminal-primitive"
import type { TerminalOutput, TerminalTransport } from "@/lib/terminal-transport"

const loadTerminalEngine = () => import("@/components/ui/terminal-engine")

type TerminalModule = Awaited<ReturnType<typeof loadTerminalEngine>>

/** Starts loading the xterm.js chunk before a terminal needs it, like on hover over the button that opens one. */
function preloadTerminal() {
  return loadTerminalEngine().then(() => undefined)
}

type UseTerminalEngineOptions = {
  controller: TerminalController
  settings: TerminalEngineSettings
  events: TerminalEngineEvents
  onStatus: (status: TerminalStatus) => void
}

/**
 * Loads the xterm.js chunk, opens it in the returned ref's element once, and attaches it to `controller`. Settings
 * reach the running terminal without opening it again; ResizeObserver fits it to the element in the next frame.
 */
function useTerminalEngine({ controller, settings, events, onStatus }: UseTerminalEngineOptions) {
  const hostRef = useRef<HTMLDivElement>(null)
  const [engine, setEngine] = useState<Awaited<ReturnType<TerminalModule["openTerminalEngine"]>>>()
  const status = useEffectEvent(onStatus)
  const initial = useEffectEvent(() => settings)
  const onData = useEffectEvent((data: string) => {
    events.onData(data)
  })
  const onResize = useEffectEvent((size: TerminalSize) => {
    events.onResize(size)
  })
  const onTitleChange = useEffectEvent((title: string) => {
    events.onTitleChange(title)
  })
  const onLink = useEffectEvent((uri: string, event: MouseEvent) => {
    events.onLink(uri, event)
  })

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    let disposed = false
    let opened: Awaited<ReturnType<TerminalModule["openTerminalEngine"]>> | undefined
    let detach: (() => void) | undefined
    status(terminalStatuses.loading)
    loadTerminalEngine()
      .then((module) =>
        module.openTerminalEngine(host, initial(), {
          onData: (data) => {
            onData(data)
          },
          onResize: (size) => {
            onResize(size)
          },
          onTitleChange: (title) => {
            onTitleChange(title)
          },
          onLink: (uri, event) => {
            onLink(uri, event)
          },
        }),
      )
      .then(
        (created) => {
          if (disposed) {
            created.dispose()
            return
          }
          opened = created
          detach = controller.attach(created)
          created.fit()
          onResize(created.size())
          setEngine(created)
          status(terminalStatuses.ready)
        },
        () => {
          if (!disposed) status(terminalStatuses.error)
        },
      )
    return () => {
      disposed = true
      detach?.()
      opened?.dispose()
      status(terminalStatuses.idle)
    }
  }, [controller])

  useEffect(() => {
    engine?.update(settings)
  }, [engine, settings])

  useLayoutEffect(() => {
    const host = hostRef.current
    if (!engine || !host || typeof ResizeObserver === "undefined") return
    let frame = 0
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        engine.requestFit()
      })
    })
    observer.observe(host)
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [engine])

  return hostRef
}

/**
 * Shows `transport`'s output through `controller` while mounted, and tells it the grid's size once the terminal knows
 * it. Keystrokes and later sizes reach it through `Terminal`'s own callbacks.
 */
function useTerminalTransport(transport: TerminalTransport | undefined, controller: TerminalController) {
  useEffect(() => {
    if (!transport) return
    const unsubscribe = transport.subscribe((data: TerminalOutput) => {
      controller.write(data)
    })
    const size = controller.size()
    if (size) transport.resize?.(size)
    return unsubscribe
  }, [transport, controller])
}

export { preloadTerminal, useTerminalEngine, useTerminalTransport }
