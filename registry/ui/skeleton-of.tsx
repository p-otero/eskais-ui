"use client"

import { Activity, Children, isValidElement, type ComponentProps, type ReactNode } from "react"

import { cn } from "@/lib/utils"

import { useSkeletonOf, type SampleKind } from "./use-skeleton-of"

const onServer = typeof window === "undefined"

// Spec: the copy lays out as the children do, in the root's own grid or flex, and keeps each top element's box (a card's
// fill, border and corners) while it hides everything inside; the bones stand in for what it hid.
const outlineClassName =
  "pointer-events-none contents select-none [&>*]:text-transparent [&>*_*]:invisible [&>:is(img,svg,video,canvas,iframe,picture)]:invisible"

// Spec: reduced motion stops the pulse outright, as Skeleton does. Perf: the layer pulses as one, not bone by bone.
const bonesClassName =
  // oxlint-disable-next-line shadcn/no-arbitrary-values -- forced colours drop backgrounds, so bones take the system's GrayText
  "pointer-events-none absolute inset-0 animate-pulse contain-strict motion-reduce:animate-none forced-color-adjust-none [&>*]:absolute [&>*]:bg-skeleton forced-colors:[&>*]:bg-[GrayText] [&>[data-kind=line]]:rounded-control"

function kindOf(children: ReactNode): SampleKind {
  const elements = Children.toArray(children)
  const first = elements[0]
  if (!isValidElement(first) || typeof first.type === "string" || typeof first.type === "symbol") return null
  const { type } = first
  const same = elements.every((element) => isValidElement(element) && element.type === type)
  return same ? { type, count: elements.length } : null
}

type SkeletonOfProps = ComponentProps<"div"> & {
  /** While true, `children` render as an outline of themselves; give them a sample record until the real one arrives. */
  loading: boolean
  /** Read by screen readers once while loading, never shown. Leave it out on each item of a list that says it for all. */
  label?: string
}

/**
 * The loading state of a component drawn from itself: `children` render hidden with a sample record (no effects run, no
 * field submits) and their outline stands in until `loading` ends. A client's first mount of a component waits a frame
 * or two for the sample; `min-h` of the loaded height keeps what is below from moving.
 */
function SkeletonOf({ loading, label, children, className, ...props }: SkeletonOfProps) {
  const { rootRef, outlineRef, layerRef } = useSkeletonOf(loading, kindOf(children))
  return (
    <div
      ref={rootRef}
      data-slot="skeleton-of"
      data-loading={loading || undefined}
      aria-busy={loading || undefined}
      className={cn(loading && "relative", className) || undefined}
      {...props}
    >
      {loading ? (
        <>
          {label ? <output className="sr-only">{label}</output> : null}
          {onServer ? (
            <fieldset
              disabled
              data-slot="skeleton-of-outline"
              inert
              aria-hidden
              data-agent-hidden
              className={outlineClassName}
            >
              {children}
            </fieldset>
          ) : (
            <fieldset
              ref={outlineRef}
              data-slot="skeleton-of-outline"
              inert
              aria-hidden
              data-agent-hidden
              className={outlineClassName}
              // Spec: hydration keeps the outline the server rendered from the sample, so no effect of it runs here, and
              // its `disabled` until the client's copy replaces it.
              suppressHydrationWarning
              dangerouslySetInnerHTML={{ __html: "" }}
            />
          )}
          <div ref={layerRef} data-slot="skeleton-of-bones" aria-hidden className={bonesClassName} />
          <Activity mode="hidden">
            {/* Spec: a disabled fieldset keeps the sample's named fields out of any form around it. */}
            <fieldset disabled data-slot="skeleton-of-sample" className="contents">
              {children}
            </fieldset>
          </Activity>
        </>
      ) : (
        children
      )}
    </div>
  )
}

export { SkeletonOf }
export type { SkeletonOfProps }
