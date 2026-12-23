"use client"

import { dataLabelsOf, resolveText, viewLabelsOf } from "@eskais/app-sdk"
import { useDataLayer, useLabels } from "@eskais/app-sdk/react"

import { buttonVariants } from "@/components/ui/button-variants"
import { LazyRetry } from "@/components/ui/lazy-retry"
import type { ResourceSavedViewsProps } from "@/components/ui/resource-saved-views"
import { LazyStatus, LoadStart, lazyModule, useDeclaredModule } from "@/components/ui/use-lazy-module"

const savedViewsPart = lazyModule(() => import("@/components/ui/resource-saved-views"), { start: LoadStart.used })
const savedViewsParts = [savedViewsPart]

/** Whether there's a view to pick or to save: without one, the saved views draw nothing. */
function hasSavedViews<T, Id, F>({ view, snapshot }: ResourceSavedViewsProps<T, Id, F>) {
  return view.views.unsaved() || view.presets.length > 0 || snapshot.views.length > 0
}

// Spec: as wide as the picker and the button that come, so the row wraps now where it will then.
function SavedViewsPlace<T, Id, F>({ view, snapshot }: ResourceSavedViewsProps<T, Id, F>) {
  const { locale } = useDataLayer()
  const labels = useLabels(viewLabelsOf)
  const { view: current } = snapshot.state
  const saved = snapshot.views.find((entry) => entry.id === current)
  const preset = view.presets.find((entry) => entry.id === current)
  const name = saved?.label ?? (preset ? resolveText(preset.label, locale) : labels.standardView)
  return (
    <div aria-hidden="true" data-slot="resource-saved-views-place" className="contents *:invisible">
      {view.views.unsaved() ? <span className={buttonVariants({ variant: "ghost" })}>{labels.saveView}</span> : null}
      {view.presets.length === 0 && snapshot.views.length === 0 ? null : (
        <span className="inline-flex h-field-control min-w-40 items-center px-control-x pe-control text-entry">
          {name}
        </span>
      )}
      {saved === undefined ? null : <span className="size-control" />}
    </div>
  )
}

/** `ResourceSavedViews` for a screen that may not show them: their place until they're here, and a retry if they fail. */
function LazySavedViews<T, Id, F>(props: ResourceSavedViewsProps<T, Id, F>) {
  const labels = useLabels(dataLabelsOf)
  const { status, part } = useDeclaredModule(savedViewsPart)
  if (status === LazyStatus.failed) return <LazyRetry modules={savedViewsParts} labels={labels} />
  if (part === undefined) return <SavedViewsPlace {...props} />
  return <part.ResourceSavedViews {...props} />
}

export { hasSavedViews, LazySavedViews, savedViewsPart }
