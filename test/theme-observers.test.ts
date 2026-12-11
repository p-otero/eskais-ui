import { expect, test, vi } from "vitest"

import { onThemeChange } from "@/components/ui/model-viewer-theme"
import { onTerminalThemeChange } from "@/components/ui/terminal-theme"

const html = document.documentElement
const settled = () => new Promise((done) => setTimeout(done))

test.each([
  ["terminal", (listener: () => void) => onTerminalThemeChange(document, listener)],
  ["model viewer", onThemeChange],
])("the %s reads its theme again on a switch, not on the transitions-off mark around it", async (_name, watch) => {
  const listener = vi.fn()
  const stop = watch(listener)
  html.setAttribute("data-appearance-switching", "")
  await settled()
  html.removeAttribute("data-appearance-switching")
  await settled()
  expect(listener).not.toHaveBeenCalled()
  html.setAttribute("data-appearance-switching", "")
  html.setAttribute("data-theme", "compact")
  await settled()
  expect(listener).toHaveBeenCalledTimes(1)
  stop()
  html.removeAttribute("data-appearance-switching")
  html.removeAttribute("data-theme")
})
