"use client"

import type { ChangeDetails } from "@ui-sdk/core"
import { usePart, usePrimitive, type PartProps } from "@ui-sdk/react/primitive"
import { useId, useImperativeHandle, useMemo, useState, type Ref } from "react"
import { CircleAlertIcon } from "lucide-react"

import {
  createTerminalController,
  openTerminalLink,
  type TerminalController,
  type TerminalSearchOptions,
  type TerminalSize,
} from "@/components/ui/terminal-controller"
import type { TerminalEngineSettings, TerminalXtermOptions } from "@/components/ui/terminal-engine"
import { terminalLabels, type TerminalLabels } from "@/components/ui/terminal-labels"
import {
  terminal,
  terminalInput,
  terminalInputReasons,
  terminalStatuses,
  type TerminalInputReason,
  type TerminalStatus,
} from "@/components/ui/terminal-primitive"
import { preloadTerminal, useTerminalEngine, useTerminalTransport } from "@/components/ui/use-terminal"
import { cnState } from "@/lib/utils"
import type { TerminalTransport } from "@/lib/terminal-transport"

/*
 * License: the terminal's layout CSS (the `[data-slot="terminal-screen"]` rules this item adds to your stylesheet) is
 * derived from xterm.js's css/xterm.css, under the MIT License:
 *
 * Copyright (c) 2017-2019, The xterm.js authors (https://github.com/xtermjs/xterm.js)
 * Copyright (c) 2014-2016, SourceLair Private Company (https://www.sourcelair.com)
 * Copyright (c) 2012-2013, Christopher Jeffrey (https://github.com/chjj/)
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in
 * all copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
 * THE SOFTWARE.
 */

type TerminalProps = Omit<PartProps<"div">, "children" | "ref" | "onResize"> & {
  /** Names the terminal for assistive tech and agents: what runs in it, like "Dev server" or "Shell". */
  label: string
  /** Drives the terminal from outside; one is made when left out, and `ref` gives either. */
  controller?: TerminalController
  ref?: Ref<TerminalController | null>
  /** Connects a process: output is shown, keystrokes and sizes go to it. Keep it stable (`useState`, `useMemo`). */
  transport?: TerminalTransport
  /** Keystrokes and pastes for the process, before `transport` gets them. Cancel `details` to drop them. */
  onData?: (data: string, details: ChangeDetails<TerminalInputReason>) => void
  /** The grid's size in cells, once it's known and whenever it changes, for the PTY. */
  onResize?: (size: TerminalSize) => void
  /** The title the process set (OSC 0 or 2), like the running command. */
  onTitleChange?: (title: string) => void
  /** A link was activated; by default an http(s) link opens in a new tab with `noopener`, other schemes don't. */
  onLinkOpen?: (uri: string, event: MouseEvent) => void
  /** CSS pixels; by default the theme's `text-body`, which follows the density. */
  fontSize?: number
  /** Shows output and takes no keystrokes, like a build log. */
  readOnly?: boolean
  /** xterm.js's screen reader mode: an accessible copy of the rows, read as output arrives. Off by default. */
  screenReaderMode?: boolean
  cursorBlink?: boolean
  /** Rows kept above the screen, 5000 by default. */
  scrollback?: number
  /** xterm.js lightens or darkens a colour until text reaches this contrast with its background: 4.5 by default. */
  minimumContrastRatio?: number
  /** Other xterm.js options, like `cursorStyle`, or `windowsPty` for a ConPTY backend. */
  xtermOptions?: TerminalXtermOptions
  labels?: Partial<TerminalLabels>
}

// Workaround: React Compiler 1.0 treats every prop read beside `props.ref` as a ref and can't memoize from a
// rest object.
function Terminal({ ref, ...props }: TerminalProps) {
  return <TerminalBody {...props} handle={ref} />
}

function TerminalBody({
  label,
  controller: ownController,
  handle,
  transport,
  onData,
  onResize,
  onTitleChange,
  onLinkOpen = openTerminalLink,
  fontSize,
  readOnly = false,
  screenReaderMode = false,
  cursorBlink = false,
  scrollback = 5000,
  minimumContrastRatio = 4.5,
  xtermOptions,
  labels: ownLabels,
  className,
  ...props
}: Omit<TerminalProps, "ref"> & { handle: TerminalProps["ref"] }) {
  const labels = { ...terminalLabels, ...ownLabels }
  const [madeController] = useState(createTerminalController)
  const controller = ownController ?? madeController
  useImperativeHandle(handle, () => controller, [controller])

  const root = usePrimitive(terminal, { handle: controller, readOnly })
  const connected = onData !== undefined || transport !== undefined
  const input = usePrimitive(terminalInput, {
    readOnly,
    agentConfirm: labels.inputConfirm,
    onData: connected
      ? (data, details) => {
          onData?.(data, details)
          if (!details.canceled) transport?.send(data)
        }
      : undefined,
  })

  const hintId = useId()
  const settings = useMemo<TerminalEngineSettings>(
    () => ({
      fontSize,
      readOnly,
      screenReaderMode,
      cursorBlink,
      scrollback,
      minimumContrastRatio,
      prompt: labels.prompt,
      tooMuchOutput: labels.tooMuchOutput,
      describedBy: hintId,
      xterm: xtermOptions,
    }),
    [
      hintId,
      fontSize,
      readOnly,
      screenReaderMode,
      cursorBlink,
      scrollback,
      minimumContrastRatio,
      labels.prompt,
      labels.tooMuchOutput,
      xtermOptions,
    ],
  )
  const hostRef = useTerminalEngine({
    controller,
    settings,
    events: {
      onData: (data) => input.api.typed(data),
      onResize: (size) => {
        onResize?.(size)
        transport?.resize?.(size)
      },
      onTitleChange: (title) => {
        root.api.setTitle(title)
        onTitleChange?.(title)
      },
      onLink: onLinkOpen,
    },
    onStatus: (status: TerminalStatus) => {
      root.api.setStatus(status)
    },
  })
  useTerminalTransport(transport, controller)

  const screen = usePart(
    input,
    "root",
    {},
    {
      "aria-label": labels.input,
      className: "relative min-h-0 flex-1 p-inline",
      children: (
        <>
          <div
            ref={hostRef}
            data-slot="terminal-screen"
            className="size-full font-mono text-body pointer-coarse:text-entry"
          />
          <span id={hintId} hidden>
            {labels.keyboard}
          </span>
        </>
      ),
    },
    "div",
  )

  return usePart(
    root,
    "root",
    {},
    {
      "aria-label": label,
      ...props,
      className: cnState(
        "relative flex h-80 min-h-0 w-full min-w-0 flex-col overflow-hidden rounded-surface border bg-(--terminal-background) text-(--terminal-foreground) has-data-focus-visible:border-ring has-data-focus-visible:ring-2 has-data-focus-visible:ring-ring",
        className,
      ),
      children: (state) => (
        <>
          {screen}
          {state.status === terminalStatuses.idle || state.status === terminalStatuses.loading ? (
            <div
              aria-hidden="true"
              data-slot="terminal-placeholder"
              className="pointer-events-none absolute inset-0 flex flex-col gap-items px-inset-item py-inset-item [&>span]:h-3 [&>span]:animate-pulse [&>span]:rounded-sm [&>span]:bg-skeleton"
            >
              <span className="w-3/5" />
              <span className="w-1/4" />
              <span className="w-2/5" />
            </div>
          ) : null}
          {state.status === terminalStatuses.error ? (
            <p
              role="alert"
              data-slot="terminal-message"
              className="absolute inset-x-0 bottom-0 m-0 flex items-center gap-inline border-t bg-card px-inset-item py-inset-item text-body-sm text-card-foreground"
            >
              <CircleAlertIcon aria-hidden className="size-4 shrink-0 text-destructive" />
              {labels.error}
            </p>
          ) : null}
        </>
      ),
    },
    "div",
  )
}

export { createTerminalController, preloadTerminal, Terminal, terminalInputReasons, terminalLabels }
export type {
  TerminalController,
  TerminalInputReason,
  TerminalLabels,
  TerminalProps,
  TerminalSearchOptions,
  TerminalSize,
  TerminalStatus,
  TerminalXtermOptions,
}
