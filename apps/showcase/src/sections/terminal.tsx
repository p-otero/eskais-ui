import { useState } from "react"

import { createTerminalController, Terminal } from "@/components/ui/terminal"

import TerminalExample from "../../../site/src/examples/terminal"
import { Section } from "../section"
import "../../../../registry/styles/terminal.css"

const ESC = "\u001b"

const buildLog = [
  `${ESC}[2m$ bun run build${ESC}[0m`,
  `${ESC}[36mvite${ESC}[0m v8.0.0 ${ESC}[32mbuilding for production...${ESC}[0m`,
  `${ESC}[32m✓${ESC}[0m 1342 modules transformed.`,
  `${ESC}[33mwarning${ESC}[0m: chunk ${ESC}[1mmarkdown-editor${ESC}[0m is larger than 500 kB`,
  `${ESC}[31merror${ESC}[0m: src/routes/task.tsx(12,3): Type 'string' is not assignable to type 'Tone'.`,
  `${ESC}[90mSee https://ui.eskais.com/guides/tone/ for the tones.${ESC}[0m`,
].join("\r\n")

function BuildLogTerminal() {
  const [controller] = useState(() => {
    const created = createTerminalController()
    created.write(buildLog)
    return created
  })
  return <Terminal label="Build log" controller={controller} readOnly className="h-48" />
}

function TerminalDemo() {
  return (
    <div className="flex w-full min-w-0 flex-col gap-group">
      <TerminalExample />
      <BuildLogTerminal />
    </div>
  )
}

function TerminalSection() {
  return (
    <Section
      title="Terminal"
      description="xterm.js in the theme's tokens, connected through a transport: here a pretend shell in the page, in a real app a PTY over a WebSocket or Electron's IPC. A read-only one shows a build's output."
    >
      <TerminalDemo />
    </Section>
  )
}

export { TerminalDemo, TerminalSection }
