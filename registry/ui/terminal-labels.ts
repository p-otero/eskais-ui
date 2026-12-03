type TerminalLabels = {
  /** Names the region that takes keystrokes: the agent entry with `sendInput` and `run`. Keep it apart from `label`. */
  input: string
  /** Said to the person before an agent's keystrokes reach the process. */
  inputConfirm: string
  /** The text box xterm.js types into, read by screen readers. */
  prompt: string
  /** Read after the prompt's name: how to leave a terminal that keeps Tab. */
  keyboard: string
  /** Announced in screen reader mode when output comes too fast to read line by line. */
  tooMuchOutput: string
  error: string
}

const terminalLabels: TerminalLabels = {
  input: "Command input",
  inputConfirm: "Types into the terminal, where it can run commands",
  prompt: "Terminal input",
  keyboard: "Press Escape, then Tab, to leave the terminal.",
  tooMuchOutput: "Too much output to announce, navigate to rows manually to read",
  error: "The terminal could not be loaded.",
}

export { terminalLabels }
export type { TerminalLabels }
