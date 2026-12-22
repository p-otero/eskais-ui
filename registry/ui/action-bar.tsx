"use client"

import { useRef, type ComponentProps } from "react"

import { useActionBar } from "@/components/ui/use-action-bar"
import { cn } from "@/lib/utils"

export const ActionBarWhileTyping = { above: "above", hide: "hide" } as const
export type ActionBarWhileTyping = (typeof ActionBarWhileTyping)[keyof typeof ActionBarWhileTyping]

type MobileActionBarProps = Omit<ComponentProps<"section">, "ref"> & {
  /** Names the bar's region. */
  label: string
  /** Over the software keyboard, or out of the way while a field outside the bar is being typed in. */
  whileTyping?: ActionBarWhileTyping
  /** Fixed at every width; otherwise a plain block in the page above the narrow breakpoint. */
  always?: boolean
}

const fixedClassName = {
  always: [
    "fixed inset-x-0 bottom-(--action-bar-bottom) z-sticky border-t bg-background/(--glass-opacity) pt-items backdrop-surface",
    "ps-[max(var(--gap-group),env(safe-area-inset-left))] pe-[max(var(--gap-group),env(safe-area-inset-right))] rtl:ps-[max(var(--gap-group),env(safe-area-inset-right))] rtl:pe-[max(var(--gap-group),env(safe-area-inset-left))]",
    "pb-[max(var(--gap-items),env(safe-area-inset-bottom)_-_var(--action-bar-bottom))]",
    "data-dialog-keyboard:bottom-[max(0px,100%-var(--dialog-viewport-bottom,100%))] data-dialog-keyboard:pb-items",
    "data-[while-typing=hide]:data-dialog-keyboard:not-focus-within:invisible",
  ].join(" "),
  narrow: [
    "narrow:fixed narrow:inset-x-0 narrow:bottom-(--action-bar-bottom) narrow:z-sticky narrow:border-t narrow:bg-background/(--glass-opacity) narrow:pt-items narrow:backdrop-surface",
    "narrow:ps-[max(var(--gap-group),env(safe-area-inset-left))] narrow:pe-[max(var(--gap-group),env(safe-area-inset-right))] narrow:rtl:ps-[max(var(--gap-group),env(safe-area-inset-right))] narrow:rtl:pe-[max(var(--gap-group),env(safe-area-inset-left))]",
    "narrow:pb-[max(var(--gap-items),env(safe-area-inset-bottom)_-_var(--action-bar-bottom))]",
    "narrow:data-dialog-keyboard:bottom-[max(0px,100%-var(--dialog-viewport-bottom,100%))] narrow:data-dialog-keyboard:pb-items",
    "narrow:data-[while-typing=hide]:data-dialog-keyboard:not-focus-within:invisible",
  ].join(" "),
}

// Spec: the height is one row of touch controls until the bar is measured, so the server's page keeps room too.
const spacerClassName = {
  always:
    "h-[calc(var(--action-bar-height,calc(var(--control-height-touch)_+_2_*_var(--gap-items)_+_env(safe-area-inset-bottom)))_+_var(--action-bar-keyboard,0px))]",
  narrow:
    "narrow:h-[calc(var(--action-bar-height,calc(var(--control-height-touch)_+_2_*_var(--gap-items)_+_env(safe-area-inset-bottom)))_+_var(--action-bar-keyboard,0px))]",
}

/**
 * A page's main actions, and what goes with them (a TimerBar), in one bar at the bottom of a narrow screen: above the
 * software keyboard, the home indicator and a MobileNav. Last in the page, where it keeps its own space.
 */
function MobileActionBar({
  label,
  whileTyping = "above",
  always = false,
  className,
  children,
  ...props
}: MobileActionBarProps) {
  const spacer = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLElement>(null)
  useActionBar(panel, spacer)
  const width = always ? "always" : "narrow"
  return (
    <div
      ref={spacer}
      data-slot="mobile-action-bar-space"
      className={cn(
        // oxlint-disable-next-line shadcn/no-arbitrary-values -- the bottom navigation's height, measured, or what an ancestor says
        "shrink-0 [--action-bar-bottom:var(--action-bar-nav,var(--mobile-nav-inset,0px))]",
        spacerClassName[width],
      )}
    >
      <section
        {...props}
        ref={panel}
        aria-label={label}
        data-slot="mobile-action-bar"
        data-while-typing={whileTyping}
        className={cn("flex flex-col gap-items", fixedClassName[width], className)}
      >
        {children}
      </section>
    </div>
  )
}

export { MobileActionBar }
export type { MobileActionBarProps }
