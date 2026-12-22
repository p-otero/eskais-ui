"use client"

import { useMemo } from "react"

import { frameOf, useAnchorName, useFieldFocus, useLocatedAll, useOutlineMark } from "@/components/ui/use-control-mark"
import type { StepTarget } from "@/lib/page-step"
import { elementOfLocated } from "@/lib/page-step-locate"
import { cssVars } from "@/lib/utils"

/** What a ring says about its control. */
const ControlMarkLook = {
  heard: "heard",
  proposed: "proposed",
  pointed: "pointed",
  working: "working",
  done: "done",
  stopped: "stopped",
  danger: "danger",
} as const
type ControlMarkLook = (typeof ControlMarkLook)[keyof typeof ControlMarkLook]

type ControlRingProps = {
  element: HTMLElement
  /** The CSS anchor the element already has. */
  anchor: string
  look: ControlMarkLook
}

/** The ring alone, on a control something else has already named. */
function ControlRing({ element, anchor, look }: ControlRingProps) {
  const isInField = useFieldFocus(element)
  const style = useMemo(
    () => cssVars({ "--mark": anchor, "--mark-radius": getComputedStyle(element).borderRadius }),
    [anchor, element],
  )
  return (
    <span
      aria-hidden
      data-slot="control-mark"
      data-look={look}
      data-field-focus={isInField ? "" : undefined}
      style={style}
    />
  )
}

/** A ring drawn on a control that neither moves the page nor covers what it says. */
function ControlMark({ element, look }: Omit<ControlRingProps, "anchor">) {
  return <ControlRing element={element} anchor={useAnchorName(element)} look={look} />
}

function ControlOutline({ element, look }: Omit<ControlRingProps, "anchor">) {
  useOutlineMark(element, look)
  return null
}

// Perf: Chrome resolves every anchor again on each layout of the page, so 100 rings above it cost 2 ms on every key a
// person types. Past a few, a mark is the control's outline, which costs nothing but can be clipped by a scroller around it.
const mostRingsAbove = 4

type ControlMarksProps = { targets: readonly StepTarget[]; look: ControlMarkLook }

const whereOnly = { whenTyped: false }

/** Marks whatever controls answer to some targets now, and follows them as the page changes. */
function ControlMarks({ targets, look }: ControlMarksProps) {
  const Mark = targets.length > mostRingsAbove ? ControlOutline : ControlMark
  return useLocatedAll(targets, whereOnly).map((located, index) => {
    const element = frameOf(elementOfLocated(located))
    // oxlint-disable-next-line react/no-array-index-key -- a target keeps its place in the list, and two may be equal
    return element ? <Mark key={index} element={element} look={look} /> : null
  })
}

export { ControlMark, ControlMarkLook, ControlMarks, ControlRing }
