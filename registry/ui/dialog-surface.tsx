"use client"

import { mergeProps, renderElement, type PartProps } from "@ui-sdk/react/primitive"
import { cva, type VariantProps } from "class-variance-authority"

import { ScrollArea, ScrollAreaScrollbar, ScrollAreaViewport } from "@/components/ui/scroll-area"
import { useRevealFocused } from "@/components/ui/use-dialog-focus"
import { cn } from "@/lib/utils"

// Perf: the surface a dialog's parts share, apart from them, so a host that draws its own dialog (NavDialogs) loads
// these classes and the body without the parts, which a lazy form loads later.
const backdropClassName =
  "fixed inset-0 z-overlay bg-overlay transition-opacity duration-dialog ease-standard data-ending-style:pointer-events-none data-ending-style:opacity-0 data-starting-style:opacity-0"

// Spec: while it morphs, the content enters and leaves at rest, and the morph moves it.
const morphClassName =
  "data-morph:data-starting-style:scale-100 data-morph:data-starting-style:opacity-100 data-morph:data-ending-style:scale-100 data-morph:data-ending-style:opacity-100"

// Workaround: iOS Safari can leave innerHeight stale and keep a closed keyboard's offsetTop, so sizes come from % and
// the visible viewport box (`useVisualViewportBox`), never viewport units. Safari 26 sizes a `fit-content` box placed
// between two edges from its flex children's 0% basis, so the content is placed from one edge with an auto height.
const dialogContentVariants = cva(
  [
    // oxlint-disable-next-line eskais/scroll-area -- the dialog element's fallback for content without a DialogBody, which is the scroll area
    "fixed inset-x-0 z-overlay mx-auto flex w-(--dialog-width) min-w-0 -translate-y-1/2 flex-col gap-group overflow-y-auto overscroll-contain rounded-floating border border-floating-border bg-popover p-inset-surface field-label-surface-popover text-popover-foreground wrap-anywhere shadow-floating outline-none transition duration-dialog ease-standard data-ending-style:pointer-events-none data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0",
    morphClassName,
    // oxlint-disable-next-line shadcn/no-arbitrary-values -- no token can read the visual viewport, which useVisualViewportBox sets on the content itself
    "top-[calc((clamp(0px,var(--dialog-viewport-top,0px),100%-var(--dialog-viewport-height,100%))+min(100%,var(--dialog-viewport-bottom,100%)))/2)] bottom-auto max-h-[min(var(--dialog-max-height),calc(var(--dialog-viewport-height,100%)-2*var(--floating-offset)))]",
    // oxlint-disable-next-line shadcn/no-arbitrary-values -- no token can read the visual viewport, which useVisualViewportBox sets on the content itself
    "data-dialog-keyboard:top-auto data-dialog-keyboard:bottom-[max(0px,100%-var(--dialog-viewport-bottom,100%))] data-dialog-keyboard:mb-floating data-dialog-keyboard:translate-y-0",
    // oxlint-disable-next-line shadcn/no-arbitrary-values -- where the close and maximize buttons sit: centred on the title's line
    "[--dialog-controls-inset:calc(var(--spacing-inset-surface)-var(--spacing-inline))] data-dialog-flush:[--dialog-controls-inset:var(--spacing-items)]",
    // oxlint-disable-next-line shadcn/no-arbitrary-values -- maximized, it fills the visible viewport inside the safe areas
    "not-narrow:data-maximized:left-[env(safe-area-inset-left)] not-narrow:data-maximized:right-[env(safe-area-inset-right)] not-narrow:data-maximized:top-[max(env(safe-area-inset-top),clamp(0px,var(--dialog-viewport-top,0px),100%-var(--dialog-viewport-height,100%)))] not-narrow:data-maximized:bottom-auto not-narrow:data-maximized:mb-0 not-narrow:data-maximized:h-[calc(var(--dialog-viewport-height,100%)-env(safe-area-inset-top)-env(safe-area-inset-bottom))] not-narrow:data-maximized:max-h-none not-narrow:data-maximized:w-auto not-narrow:data-maximized:max-w-none not-narrow:data-maximized:translate-y-0 not-narrow:data-maximized:rounded-none not-narrow:data-maximized:border-0",
  ],
  {
    variants: {
      size: {
        sm: "max-w-sm",
        md: "max-w-lg",
        lg: "max-w-3xl",
        xl: "max-w-6xl",
        // oxlint-disable-next-line shadcn/no-arbitrary-values -- no token can read the visual viewport, which useVisualViewportBox sets on the content itself
        full: "h-[min(var(--dialog-max-height),calc(var(--dialog-viewport-height,100%)-2*var(--floating-offset)))] max-w-none",
      },
      sheet: {
        true: [
          "narrow:top-auto narrow:bottom-[max(0px,100%-var(--dialog-viewport-bottom,100%))] narrow:mb-0 narrow:translate-y-0 narrow:data-dialog-keyboard:mb-0 narrow:max-h-[min(var(--sheet-max-height),calc(var(--dialog-viewport-height,100%)-var(--floating-offset)))] narrow:w-full narrow:max-w-none narrow:rounded-b-none narrow:border-b-0 narrow:data-ending-style:translate-y-full narrow:data-ending-style:scale-100 narrow:data-starting-style:translate-y-full narrow:data-starting-style:scale-100 narrow:motion-reduce:data-ending-style:translate-y-0 narrow:motion-reduce:data-starting-style:translate-y-0 narrow:data-morph:data-ending-style:translate-y-0 narrow:data-morph:data-starting-style:translate-y-0",
          "narrow:pb-[max(var(--spacing-inset-surface),env(safe-area-inset-bottom))] narrow:data-dialog-keyboard:pb-inset-surface narrow:data-dialog-flush:pb-[env(safe-area-inset-bottom)] narrow:data-dialog-flush:data-dialog-keyboard:pb-0",
        ].join(" "),
        false: "",
      },
    },
    defaultVariants: { size: "md", sheet: true },
  },
)

/** `md`, a bottom sheet on narrow screens. */
const contentClassName = dialogContentVariants()

type DialogSize = NonNullable<VariantProps<typeof dialogContentVariants>["size"]>

/**
 * Scrolls between the header and footer and clips the hidden inputs of Select and Checkbox. While its content
 * overflows, it ends `inset-surface` below the last child, and a focused field stops that far from its edges. Under
 * `data-dialog-flush` it drops its padding; keep the sides with `in-data-dialog-flush:px-inset-surface`. Its top and
 * bottom padding leave room for a focus ring and its margins take it back, so the spacing around it stays the same.
 */
function DialogBody({ className, render, ...props }: PartProps<"div">) {
  const revealFocused = useRevealFocused()
  return (
    <ScrollArea
      className={cn(
        "-mx-inset-surface -mt-(--dialog-ring-room) flex min-h-0 min-w-0 flex-1 flex-col not-data-overflow-y:-mb-(--dialog-ring-room) in-data-dialog-flush:mx-0",
        // oxlint-disable-next-line shadcn/no-arbitrary-values -- one value for the padding and the margins that cancel it, none in a flush dialog
        "[--dialog-ring-room:var(--spacing-inline)] in-data-dialog-flush:[--dialog-ring-room:0px]",
      )}
    >
      <ScrollAreaViewport
        render={(viewport) =>
          renderElement(
            "div",
            mergeProps(viewport, revealFocused, props, {
              "data-slot": "dialog-body",
              className: cn(
                "relative flex h-auto min-h-0 min-w-0 flex-1 flex-col gap-group overscroll-contain scroll-py-inset-surface px-inset-surface py-(--dialog-ring-room) not-in-data-dialog-flush:data-overflow-y:pb-inset-surface in-data-dialog-flush:px-0",
                className,
              ),
            }),
            render,
          )
        }
      />
      <ScrollAreaScrollbar data-agent-hidden="" />
    </ScrollArea>
  )
}

export { DialogBody, backdropClassName, contentClassName, dialogContentVariants }
export type { DialogSize }
