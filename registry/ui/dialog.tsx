"use client"

import {
  Dialog as DialogRoot,
  DialogBackdrop as DialogBackdropPrimitive,
  DialogClose as DialogClosePrimitive,
  DialogContent as DialogContentPrimitive,
  DialogDescription as DialogDescriptionPrimitive,
  DialogTitle as DialogTitlePrimitive,
  DialogTrigger as DialogTriggerPrimitive,
  createDialogController,
} from "@ui-sdk/react/dialog"
import { renderElement, type PartProps } from "@ui-sdk/react/primitive"
import { useCallback, useRef, type ComponentProps, type ReactNode, type Ref, type RefObject } from "react"

import { buttonVariants, type ButtonLookProps } from "@/components/ui/button"
import {
  DialogBody,
  backdropClassName,
  contentClassName,
  dialogContentVariants,
  type DialogSize,
} from "@/components/ui/dialog-surface"
import { ControlTooltip } from "@/components/ui/tooltip"
import {
  DialogLabelsProvider,
  dialogControlsClearance,
  dialogLabels,
  useDialogLabels,
  useDialogWindow,
  type DialogButtonsProps,
  type DialogFrameProps,
  type DialogLabels,
  type DialogWindowProps,
} from "@/components/ui/dialog-window"
import { focusedElement, mayReturnFocus, useFocusAboveKeyboard } from "@/components/ui/use-dialog-focus"
import { useVisualViewportBox } from "@/components/ui/use-dialog-viewport"
import { cn, cnState } from "@/lib/utils"
import { assumeType } from "@/lib/narrow"
import { createDialogWindowController, type DialogWindowController } from "@/components/ui/dialog-window-primitive"
import {
  MorphContext,
  useMorphClose,
  useMorphContent,
  useMorphRoot,
  useMorphState,
  type MorphScope,
} from "@/components/ui/use-morph"
import type { MorphFrom } from "@/lib/morph"

type DialogProps = ComponentProps<typeof DialogRoot> & {
  /**
   * Grows the content out of what opened it and shrinks it back there on closing, from code too: `true` for the
   * trigger that opened it (or its `data-morph-source` ancestor), or an element or a function that finds one. With
   * nothing on screen to return to it fades, and under reduced motion nothing moves. Loads once a dialog that has it
   * mounts.
   */
  morph?: MorphFrom
}

function Dialog({ morph, onOpenChange, children, ...props }: DialogProps) {
  const morphing = useMorphRoot(morph, onOpenChange, props.open !== undefined)
  return (
    <>
      {morphing.scope && <MorphClose scope={morphing.scope} open={props.open} />}
      <DialogRoot {...props} onOpenChange={morphing.onOpenChange}>
        <MorphContext value={morphing.scope}>{children}</MorphContext>
      </DialogRoot>
    </>
  )
}

function MorphClose({ scope, open }: { scope: MorphScope; open: boolean | undefined }) {
  useMorphClose(scope, open)
  return null
}

function MorphState({ scope, open }: { scope: MorphScope; open: boolean }) {
  useMorphState(scope, open)
  return null
}

function withMorphState<State extends { open: boolean }>(
  scope: MorphScope | null,
  children: ReactNode | ((state: State) => ReactNode),
) {
  if (!scope) return children
  return (state: State) => (
    <>
      {typeof children === "function" ? children(state) : children}
      <MorphState scope={scope} open={state.open} />
    </>
  )
}

function DialogTrigger({
  className,
  variant = "outline",
  size,
  tooltip,
  ...props
}: Omit<ComponentProps<typeof DialogTriggerPrimitive>, "aria-label"> & ButtonLookProps) {
  return (
    <ControlTooltip label={props["aria-label"]} tooltip={tooltip} iconOnly={size === "icon"}>
      <DialogTriggerPrimitive className={cnState(buttonVariants({ variant, size }), className)} {...props} />
    </ControlTooltip>
  )
}

function DialogBackdrop({ className, ...props }: ComponentProps<typeof DialogBackdropPrimitive>) {
  return <DialogBackdropPrimitive className={cnState(backdropClassName, className)} {...props} />
}

type DialogContentProps = ComponentProps<typeof DialogContentPrimitive> & {
  /** `sm` 24rem, `md` 32rem (default), `lg` 48rem, `xl` 72rem; `full` fills its container less `--floating-offset`. */
  size?: DialogSize
  /** On narrow screens it rises from the bottom as a full-width sheet; `false` keeps it centered. */
  sheet?: boolean
} & DialogWindowProps

type FinalFocus = ComponentProps<typeof DialogContentPrimitive>["finalFocus"]

const NO_FINAL_FOCUS = "none" satisfies FinalFocus
const TRIGGER_FOCUS = "trigger" satisfies FinalFocus
const FULL_SIZE: DialogSize = "full"

function OpenGuards({
  contentRef,
  parentClassName,
}: {
  contentRef: RefObject<HTMLElement | null>
  parentClassName?: string
}) {
  useVisualViewportBox(contentRef, parentClassName)
  useFocusAboveKeyboard(contentRef, parentClassName !== undefined)
  return null
}

function withOpenGuards(content: ReactNode, contentRef: RefObject<HTMLElement | null>, parentClassName?: string) {
  return (
    <>
      {content}
      <OpenGuards contentRef={contentRef} parentClassName={parentClassName} />
    </>
  )
}

function assignRef(ref: Ref<HTMLElement> | undefined, element: HTMLElement | null) {
  if (typeof ref === "function") return ref(element)
  if (ref) ref.current = element
  return undefined
}

function focusWhereItIs() {
  // Workaround: UI SDK types the final focus as an HTMLElement, though it only focuses it (the body or an SVG can hold focus).
  return focusedElement() ?? assumeType<HTMLElement | null>(document.activeElement)
}

function resolveFocusTarget(target: Exclude<FinalFocus, typeof NO_FINAL_FOCUS>) {
  if (target === undefined || target === TRIGGER_FOCUS) return null
  if (typeof target === "function") return target()
  if (typeof target === "string") return document.querySelector<HTMLElement>(target)
  return target
}

/**
 * Give the content the returned `finalFocus` and `attach` (as its ref), and its children through `wrap`. Focus stays
 * where it is while another modal holds it. `viewportParentClassName` puts the visible viewport box on the content's
 * parent instead.
 */
function useFocusReturn(
  finalFocus: FinalFocus,
  forwarded?: Ref<HTMLElement>,
  { viewportParentClassName }: { viewportParentClassName?: string } = {},
) {
  const contentRef = useRef<HTMLElement | null>(null)
  const guarded = () => (mayReturnFocus(contentRef.current) ? resolveFocusTarget(finalFocus) : focusWhereItIs())
  function wrap<State>(children: ReactNode | ((state: State) => ReactNode)) {
    return typeof children === "function"
      ? (state: State) => withOpenGuards(children(state), contentRef, viewportParentClassName)
      : withOpenGuards(children, contentRef, viewportParentClassName)
  }
  const attach = useCallback(
    (element: HTMLElement | null) => {
      contentRef.current = element
      return assignRef(forwarded, element)
    },
    [forwarded],
  )
  return { finalFocus: finalFocus === NO_FINAL_FOCUS ? finalFocus : guarded, wrap, attach }
}

function withControls<State>(children: ReactNode | ((state: State) => ReactNode), controls: ReactNode) {
  if (controls === null) return children
  return typeof children === "function" ? (
    (state: State) => (
      <>
        {children(state)}
        {controls}
      </>
    )
  ) : (
    <>
      {children}
      {controls}
    </>
  )
}

function DialogContent({
  className,
  size = "md",
  sheet = true,
  finalFocus,
  ref,
  children,
  closeButton,
  maximizable,
  maximized,
  defaultMaximized,
  onMaximizedChange,
  windowController,
  labels,
  ...props
}: DialogContentProps) {
  const morph = useMorphContent(ref)
  const { attach, finalFocus: returnFocus, wrap } = useFocusReturn(finalFocus, morph.attach)
  const { controls, attributes } = useDialogWindow({
    closeButton,
    maximizable: maximizable ?? size !== FULL_SIZE,
    maximized,
    defaultMaximized,
    onMaximizedChange,
    windowController,
    labels,
  })
  return (
    <DialogContentPrimitive
      ref={attach}
      data-size={size}
      data-sheet={sheet ? "" : undefined}
      {...attributes}
      className={cnState(dialogContentVariants({ size, sheet }), className)}
      finalFocus={returnFocus}
      {...props}
    >
      {wrap(withMorphState(morph.scope, withControls(children, controls)))}
    </DialogContentPrimitive>
  )
}

function DialogHeader({ className, render, ...props }: PartProps<"div">) {
  return renderElement(
    "div",
    {
      "data-slot": "dialog-header",
      className: cn("flex shrink-0 flex-col gap-inline", dialogControlsClearance, className),
      ...props,
    },
    render,
  )
}

function DialogFooter({ className, render, ...props }: PartProps<"div">) {
  return renderElement(
    "div",
    {
      "data-slot": "dialog-footer",
      className: cn("flex shrink-0 flex-col-reverse gap-items sm:flex-row sm:justify-end", className),
      ...props,
    },
    render,
  )
}

function DialogTitle({ className, ...props }: ComponentProps<typeof DialogTitlePrimitive>) {
  return <DialogTitlePrimitive className={cnState("text-title leading-none", className)} {...props} />
}

function DialogDescription({ className, ...props }: ComponentProps<typeof DialogDescriptionPrimitive>) {
  return <DialogDescriptionPrimitive className={cnState("text-sm text-muted-foreground", className)} {...props} />
}

function DialogClose({
  className,
  variant = "outline",
  size,
  tooltip,
  ...props
}: Omit<ComponentProps<typeof DialogClosePrimitive>, "aria-label"> & ButtonLookProps) {
  return (
    <ControlTooltip label={props["aria-label"]} tooltip={tooltip} iconOnly={size === "icon"}>
      <DialogClosePrimitive className={cnState(buttonVariants({ variant, size }), className)} {...props} />
    </ControlTooltip>
  )
}

export {
  Dialog,
  DialogBackdrop,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogLabelsProvider,
  DialogTitle,
  DialogTrigger,
  backdropClassName,
  contentClassName,
  createDialogController,
  createDialogWindowController,
  dialogContentVariants,
  dialogLabels,
  useDialogLabels,
  useFocusReturn,
}
export type {
  DialogButtonsProps,
  DialogContentProps,
  DialogFrameProps,
  DialogLabels,
  DialogSize,
  DialogWindowController,
}
