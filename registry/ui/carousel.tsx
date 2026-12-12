"use client"

import {
  Carousel as CarouselPrimitive,
  CarouselContent as CarouselContentPrimitive,
  CarouselIndicator as CarouselIndicatorPrimitive,
  CarouselIndicatorGroup as CarouselIndicatorGroupPrimitive,
  CarouselItem as CarouselItemPrimitive,
  CarouselNext as CarouselNextPrimitive,
  CarouselPlayToggle as CarouselPlayTogglePrimitive,
  CarouselPrevious as CarouselPreviousPrimitive,
  CarouselViewport as CarouselViewportPrimitive,
  createCarouselController,
  type CarouselState,
} from "@ui-sdk/react/carousel"
import { mergeProps } from "@ui-sdk/react/primitive"
import { createContext, useContext, useMemo, useState, type ComponentProps, type ReactNode } from "react"
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react"

import { buttonVariants } from "@/components/ui/button"
import { ScrollArea, ScrollAreaScrollbar, ScrollAreaViewport } from "@/components/ui/scroll-area"
import { ControlTooltip, type ControlTooltipOption } from "@/components/ui/tooltip"
import { cn, cnState } from "@/lib/utils"

const stepClassName = buttonVariants({ variant: "outline", size: "icon" })

const CarouselStateContext = createContext<CarouselState | null>(null)

function CarouselStateProvider({ state, children }: { state: CarouselState; children: ReactNode }) {
  const { page, pageCount, playing, orientation, canPrevious, canNext } = state
  const value = useMemo(
    () => ({ page, pageCount, playing, orientation, canPrevious, canNext }),
    [page, pageCount, playing, orientation, canPrevious, canNext],
  )
  return <CarouselStateContext value={value}>{children}</CarouselStateContext>
}

function Carousel({ className, children, ...props }: ComponentProps<typeof CarouselPrimitive>) {
  return (
    <CarouselPrimitive className={cnState("relative flex flex-col gap-group", className)} {...props}>
      {(state) => (
        <CarouselStateProvider state={state}>
          {typeof children === "function" ? children(state) : children}
        </CarouselStateProvider>
      )}
    </CarouselPrimitive>
  )
}

/** Only inside a `Carousel`. `page` counts from 1; `pageCount` is null until the slides are measured, as on the server. */
function useCarouselState() {
  const state = useContext(CarouselStateContext)
  if (!state) throw new Error("useCarouselState must be inside a Carousel.")
  return state
}

type CarouselLabels = {
  /** Shown and announced, like "2 of 3". */
  status: (page: number, pageCount: number) => string
}

const defaultCarouselLabels: CarouselLabels = { status: (page, pageCount) => `${String(page)} of ${String(pageCount)}` }

type CarouselStatusProps = Omit<ComponentProps<"p">, "children"> & {
  labels?: Partial<CarouselLabels>
}

/** Announced politely when the page changes, never on load or while the carousel rotates. */
function CarouselStatus({ className, labels, ...props }: CarouselStatusProps) {
  const { page, pageCount, playing } = useCarouselState()
  const status = labels?.status ?? defaultCarouselLabels.status
  const text = pageCount === null ? "" : status(page, pageCount)
  const [shownPage, setShownPage] = useState(page)
  const [announcement, setAnnouncement] = useState("")
  if (page !== shownPage) {
    setShownPage(page)
    setAnnouncement(text)
  }
  return (
    <p
      data-slot="carousel-status"
      className={cn("text-body-sm text-muted-foreground tabular-nums", className)}
      {...props}
    >
      <span aria-hidden="true">{text}</span>
      <span className="sr-only" aria-live={playing ? "off" : "polite"} aria-atomic="true">
        {announcement}
      </span>
    </p>
  )
}

function CarouselViewport({ className, ...props }: ComponentProps<typeof CarouselViewportPrimitive>) {
  const { orientation } = useCarouselState()
  return (
    <ScrollArea className="min-w-0 flex-1 overflow-visible">
      <ScrollAreaViewport
        render={(viewport) => (
          <CarouselViewportPrimitive
            {...mergeProps(viewport, props)}
            className={cnState(
              "h-full w-full rounded-surface outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background data-dragging:cursor-grabbing",
              className,
            )}
          />
        )}
      />
      <ScrollAreaScrollbar
        orientation={orientation}
        data-agent-hidden=""
        className="pointer-events-none data-[orientation=horizontal]:px-(--surface-radius) data-[orientation=vertical]:py-(--surface-radius)"
      />
    </ScrollArea>
  )
}

function CarouselContent({ className, ...props }: ComponentProps<typeof CarouselContentPrimitive>) {
  return (
    <CarouselContentPrimitive
      className={cnState("flex gap-section data-[orientation=vertical]:flex-col", className)}
      {...props}
    />
  )
}

function CarouselItem({ className, ...props }: ComponentProps<typeof CarouselItemPrimitive>) {
  return <CarouselItemPrimitive className={cnState("min-w-0 basis-full", className)} {...props} />
}

function CarouselPrevious({
  className,
  children,
  "aria-label": label = "Previous slide",
  tooltip,
  ...props
}: ComponentProps<typeof CarouselPreviousPrimitive> & { tooltip?: ControlTooltipOption }) {
  return (
    <ControlTooltip label={label} tooltip={tooltip} iconOnly={children === undefined}>
      <CarouselPreviousPrimitive aria-label={label} className={cnState(stepClassName, className)} {...props}>
        {children ?? (
          <ChevronLeftIcon className="in-data-[orientation=horizontal]:rtl:rotate-180 in-data-[orientation=vertical]:rotate-90" />
        )}
      </CarouselPreviousPrimitive>
    </ControlTooltip>
  )
}

function CarouselNext({
  className,
  children,
  "aria-label": label = "Next slide",
  tooltip,
  ...props
}: ComponentProps<typeof CarouselNextPrimitive> & { tooltip?: ControlTooltipOption }) {
  return (
    <ControlTooltip label={label} tooltip={tooltip} iconOnly={children === undefined}>
      <CarouselNextPrimitive aria-label={label} className={cnState(stepClassName, className)} {...props}>
        {children ?? (
          <ChevronRightIcon className="in-data-[orientation=horizontal]:rtl:rotate-180 in-data-[orientation=vertical]:rotate-90" />
        )}
      </CarouselNextPrimitive>
    </ControlTooltip>
  )
}

function CarouselIndicatorGroup({ className, ...props }: ComponentProps<typeof CarouselIndicatorGroupPrimitive>) {
  return (
    <CarouselIndicatorGroupPrimitive
      className={cnState("flex items-center justify-center gap-inline", className)}
      {...props}
    />
  )
}

type CarouselIndicatorProps = ComponentProps<typeof CarouselIndicatorPrimitive> & {
  label?: (page: number) => string
}

const slideLabel = (page: number) => `Slide ${page}`

function CarouselIndicator({ className, page, label = slideLabel, ...props }: CarouselIndicatorProps) {
  return (
    <CarouselIndicatorPrimitive
      page={page}
      aria-label={page === undefined ? undefined : label(page)}
      className={cnState(
        "group/indicator inline-flex size-control-sm cursor-pointer items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
      {...props}
    >
      <span
        aria-hidden="true"
        className="size-2 rounded-full bg-input-strong transition-colors group-data-selected/indicator:bg-primary"
      />
    </CarouselIndicatorPrimitive>
  )
}

function CarouselPlayToggle({
  className,
  tooltip,
  ...props
}: ComponentProps<typeof CarouselPlayTogglePrimitive> & { tooltip?: ControlTooltipOption }) {
  return (
    <ControlTooltip label={props["aria-label"]} tooltip={tooltip}>
      <CarouselPlayTogglePrimitive className={cnState(stepClassName, className)} {...props} />
    </ControlTooltip>
  )
}

export {
  Carousel,
  CarouselContent,
  CarouselIndicator,
  CarouselIndicatorGroup,
  CarouselItem,
  CarouselNext,
  CarouselPlayToggle,
  CarouselPrevious,
  CarouselStatus,
  CarouselViewport,
  createCarouselController,
  useCarouselState,
}
export type { CarouselIndicatorProps, CarouselLabels, CarouselStatusProps }
export type { CarouselController, CarouselOrientation, CarouselState } from "@ui-sdk/react/carousel"
