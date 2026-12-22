"use client"

import { resolveText, type View, type ViewSnapshot } from "@eskais/app-sdk"
import { viewLabelsOf } from "@eskais/app-sdk"
import { useDataLayer, useLabels } from "@eskais/app-sdk/react"

import { Badge } from "@/components/ui/badge"
import { Select } from "@/components/ui/select"

const allViews = "$all"

type ResourceViewSelectProps<T, Id, F> = {
  view: View<T, F, Id>
  snapshot: ViewSnapshot<F>
}

/**
 * Picks a view: the list as it starts, a preset or a saved view (the default and the browser-only ones say so), with
 * "Modified" beside it once the state moves away. Nothing while there are no presets or saved views to pick. Saved
 * views load after mount, so the server and the first render show the presets and the one applied from the URL.
 */
function ResourceViewSelect<T, Id, F>({ view, snapshot }: ResourceViewSelectProps<T, Id, F>) {
  const { locale } = useDataLayer()
  const labels = useLabels(viewLabelsOf)
  const currentId = snapshot.state.view
  if (view.presets.length === 0 && snapshot.views.length === 0) return null
  const hasOwnDefault = snapshot.views.some((entry) => entry.isDefault === true)
  const options = [
    { value: allViews, label: hasOwnDefault ? labels.allRows : labels.standardView },
    ...view.presets.map((preset) => ({ value: preset.id, label: resolveText(preset.label, locale) })),
    ...snapshot.views.map((entry) => {
      const notes = [
        ...(entry.isDefault === true ? [labels.defaultView] : []),
        ...(entry.local === true ? [labels.onlyThisBrowser] : []),
      ]
      return { value: entry.id, label: entry.label, ...(notes.length > 0 ? { description: notes.join(" · ") } : {}) }
    }),
  ]
  return (
    <>
      <Select
        aria-label={labels.views(view.resource.in(locale).label(2))}
        options={options}
        value={currentId ?? allViews}
        onValueChange={(id) => {
          if (id === allViews || id === null) view.setState({ filter: {}, search: "", view: undefined })
          else view.views.apply(id)
        }}
        triggerProps={{ className: "w-auto min-w-40" }}
      />
      {view.views.modified() ? (
        <Badge variant="outline" data-slot="resource-view-modified">
          {labels.viewModified}
        </Badge>
      ) : null}
    </>
  )
}

export { ResourceViewSelect }
export type { ResourceViewSelectProps }
