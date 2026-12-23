import { useState } from "react"
import { EraserIcon, SearchIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { createTerminalController, Terminal } from "@/components/ui/terminal"
import { createTerminalTransport, type TerminalOutput } from "@/lib/terminal-transport"

const ESC = "\u001b"
const CLEAR = "clear"
const prompt = `${ESC}[32mdemo${ESC}[0m:${ESC}[34m~${ESC}[0m$ `
const files = ["README.md", "package.json", "src/", "tests/"]

const swatch = (code: number) => `${ESC}[${String(code)}m ${String(code).padEnd(3)}${ESC}[0m`

function colours() {
  const normal = [30, 31, 32, 33, 34, 35, 36, 37].map(swatch).join("")
  const bright = [90, 91, 92, 93, 94, 95, 96, 97].map(swatch).join("")
  const backgrounds = [40, 41, 42, 43, 44, 45, 46, 47].map((code) => `${ESC}[${String(code)}m    ${ESC}[0m`).join("")
  return `${normal}\r\n${bright}\r\n${backgrounds}\r\n`
}

function answer(command: string) {
  const [name = "", ...args] = command.trim().split(/\s+/)
  if (name === "") return ""
  if (name === "help") return "Try ls, echo <text>, colours, whoami or clear.\r\n"
  if (name === "ls")
    return `${files.map((file) => (file.endsWith("/") ? `${ESC}[1;34m${file}${ESC}[0m` : file)).join("  ")}\r\n`
  if (name === "echo") return `${args.join(" ")}\r\n`
  if (name === "colours" || name === "colors") return colours()
  if (name === "whoami") return "someone trying Eskais UI\r\n"
  if (name === CLEAR) return `${ESC}[2J${ESC}[H`
  return `${ESC}[31m${name}: command not found${ESC}[0m\r\n`
}

// A pretend shell in the page, so the example runs without a server. A real one sends keystrokes to a PTY over a
// WebSocket (webSocketTransport) or Electron's IPC, and writes back what the PTY prints.
function createEchoShell() {
  const writers = new Set<(data: TerminalOutput) => void>()
  const print = (data: string) => writers.forEach((write) => write(data))
  let line = ""
  let greeted = false
  return createTerminalTransport({
    subscribe(write) {
      writers.add(write)
      if (!greeted) {
        greeted = true
        write(`Welcome to the Eskais UI terminal. Type ${ESC}[1mhelp${ESC}[0m and press Enter.\r\n${prompt}`)
      }
      return () => writers.delete(write)
    },
    send(data) {
      if (data.startsWith(ESC)) return
      for (const char of data) {
        if (char === "\r") {
          print(`\r\n${answer(line)}${prompt}`)
          line = ""
        } else if (char === "\u007f") {
          if (line.length === 0) continue
          line = line.slice(0, -1)
          print("\b \b")
        } else if (char === "\u0003") {
          line = ""
          print(`^C\r\n${prompt}`)
        } else if (char >= " ") {
          line += char
          print(char)
        }
      }
    },
  })
}

export default function TerminalDemo() {
  const [shell] = useState(createEchoShell)
  const [controller] = useState(createTerminalController)
  return (
    <div className="flex w-full max-w-3xl flex-col">
      <div className="flex flex-wrap items-center justify-between gap-items rounded-t-surface border border-b-0 bg-muted px-inset-item py-inline">
        <span className="font-mono text-caption text-muted-foreground">Demo shell</span>
        <div className="flex flex-wrap items-center gap-inline">
          <Button variant="ghost" size="sm" onClick={() => controller.findNext("command")}>
            <SearchIcon />
            Find “command”
          </Button>
          <Button variant="ghost" size="sm" onClick={() => controller.clear()}>
            <EraserIcon />
            Clear screen
          </Button>
        </div>
      </div>
      <Terminal label="Demo shell" controller={controller} transport={shell} className="h-72 rounded-t-none" />
    </div>
  )
}
