"use client"

import { useState, type AriaAttributes, type ReactNode } from "react"

import { LazyRetry } from "@/components/ui/lazy-retry"
import { askFor, type LazyModule } from "@/components/ui/use-lazy-module"
import { useLazyTrigger } from "@/components/ui/use-lazy-trigger"

type LazyToolButton = ReturnType<typeof useLazyTrigger>["trigger"] & {
  "aria-haspopup": NonNullable<AriaAttributes["aria-haspopup"]>
  "aria-expanded": false
}

type LazyToolProps<Module> = {
  module: LazyModule<Module>
  /** The button opens a menu, which the arrows open too, or a dialog (default). */
  opensMenu?: boolean
  labels: { failed: string; retry: string }
  /** The tool's button, as the tool draws it: spread these props on a `Button`. */
  renderButton: (props: LazyToolButton) => ReactNode
  /** The tool from its module. `pressed` says its button was pressed before it was here, so it opens as it mounts. */
  children: (module: Module, pressed: boolean) => ReactNode
}

/**
 * A menu or a dialog the app declared, whose module loads beside the screen: its button is there from the first render
 * and in the server's HTML, for people and agents, and the tool takes its place once it's here.
 */
function LazyTool<Module>({ module, opensMenu = false, labels, renderButton, children }: LazyToolProps<Module>) {
  const [failed, setFailed] = useState(false)
  const { loaded, pressed, trigger } = useLazyTrigger(module, {
    opensMenu,
    onFailed: () => {
      setFailed(true)
    },
  })
  askFor(module)
  if (loaded !== undefined) return children(loaded, pressed)
  return (
    <>
      {renderButton({ "aria-haspopup": opensMenu ? "menu" : "dialog", "aria-expanded": false, ...trigger })}
      {failed ? <LazyRetry modules={[module]} labels={labels} /> : null}
    </>
  )
}

export { LazyTool }
export type { LazyToolButton, LazyToolProps }
